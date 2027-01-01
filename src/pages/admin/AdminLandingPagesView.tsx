import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Eye,
  Flame,
  FoldVertical,
  Globe,
  Layers,
  Loader2,
  Lock,
  Monitor,
  MousePointerClick,
  Palette,
  Pencil,
  Plus,
  Redo2,
  RefreshCw,
  Rocket,
  Save,
  Search,
  Settings2,
  Share2,
  Smartphone,
  Split,
  Tablet,
  Trash2,
  Undo2,
  UnfoldVertical,
  Wand2,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  buildLandingPagePath,
  buildLandingPageUrl,
  checkLandingSlugAvailable,
  clearLandingPageHeatmapClicks,
  cloneLandingPageWithSlug,
  createDefaultLandingBlock,
  createEmptyLandingPage,
  deleteLandingPage,
  fetchLandingPageAbDailyStats,
  fetchLandingPageAbStat,
  fetchLandingPageAbStatsMap,
  fetchLandingPageActivityLogs,
  fetchLandingPageHeatmapClicks,
  fetchLandingPagesLimited,
  makeBlockId,
  MAX_LANDING_BLOCKS,
  normalizeLandingSlug,
  renameLandingPageSlug,
  resetLandingPageAbStats,
  sanitizeSlugDraft,
  saveLandingPage,
  toggleLandingPageStatus,
} from '../../lib/landingPageService';
import type { LandingPageActivityEntry } from '../../lib/landingPageService';
import {
  buildVariantPageSnapshot,
  computeAbTestMetrics,
  extractTimestampMillis,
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
import { UtmLinkBuilderTool } from '../../components/admin/UtmLinkBuilderTool';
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

function formatRelativeActivity(value: unknown): string {
  const ms = extractTimestampMillis(value);
  if (!ms) return 'No activity yet';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function getPageTotalMetrics(stat?: LandingPageAbStat | null) {
  const views = Math.max(0, Math.floor((stat?.viewsA || 0) + (stat?.viewsB || 0)));
  const clicks = Math.max(0, Math.floor((stat?.conversionsA || 0) + (stat?.conversionsB || 0)));
  const ctr = views > 0 ? (clicks / views) * 100 : 0;
  return { views, clicks, ctr };
}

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
  const [slugDraft, setSlugDraft] = useState('');
  const [slugAvailability, setSlugAvailability] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [editorTab, setEditorTab] = useState<EditorTab>('content');
  const [showPreview, setShowPreview] = useState(true);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [addBlockOpen, setAddBlockOpen] = useState(false);
  const [showUtmBuilder, setShowUtmBuilder] = useState(false);

  // Inline list card URL slug editor ("edit" = rename existing URL, "new" = clone to a new URL slug)
  const [inlineSlugState, setInlineSlugState] = useState<{
    sourceSlug: string;
    mode: 'edit' | 'new';
    draft: string;
    busy: boolean;
    error: string | null;
    availability: 'idle' | 'checking' | 'available' | 'taken';
  } | null>(null);
  const [listNotice, setListNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const settingsSlugInputRef = useRef<HTMLInputElement | null>(null);

  // Editor history, unsaved guard, section selection & drag-and-drop state
  const [savedSnapshot, setSavedSnapshot] = useState<string>('');
  const [historyPast, setHistoryPast] = useState<LandingPage[]>([]);
  const [historyFuture, setHistoryFuture] = useState<LandingPage[]>([]);
  const [pendingLeaveEditor, setPendingLeaveEditor] = useState(false);
  const [expandedBlockIds, setExpandedBlockIds] = useState<Set<string>>(() => new Set());
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [dragBlockIndex, setDragBlockIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const editingRef = useRef<LandingPage | null>(null);
  editingRef.current = editing;
  const savingRef = useRef(false);
  savingRef.current = saving;
  const lastHistoryPushRef = useRef(0);
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const handleSaveRef = useRef<(nextStatus?: LandingPageStatus) => Promise<void>>(async () => {});

  // A/B testing state
  const [abStatsMap, setAbStatsMap] = useState<Record<string, LandingPageAbStat>>({});
  const [activityLogs, setActivityLogs] = useState<LandingPageActivityEntry[]>([]);
  const [showAllActivity, setShowAllActivity] = useState(false);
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
      const [list, abMap, logs] = await Promise.all([
        fetchLandingPagesLimited(),
        fetchLandingPageAbStatsMap(),
        fetchLandingPageActivityLogs(30),
      ]);
      setPages(list);
      setAbStatsMap(abMap);
      setActivityLogs(logs);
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
    let totalViews = 0;
    let totalClicks = 0;
    for (const p of pages) {
      const m = getPageTotalMetrics(abStatsMap[p.slug]);
      totalViews += m.views;
      totalClicks += m.clicks;
    }
    const avgCtr = totalViews > 0 ? (totalClicks / totalViews) * 100 : 0;
    return {
      total: pages.length,
      published,
      drafts: pages.length - published,
      totalViews,
      totalClicks,
      avgCtr,
      latestActivityAt: activityLogs[0]?.createdAt,
    };
  }, [pages, abStatsMap, activityLogs]);

  const latestActivityBySlug = useMemo(() => {
    const map: Record<string, LandingPageActivityEntry> = {};
    for (const page of pages) {
      const needle = `/lp/${page.slug}`;
      const match = activityLogs.find((entry) => entry.targetTitle.includes(needle));
      if (match) map[page.slug] = match;
    }
    return map;
  }, [pages, activityLogs]);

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

  const MAX_EDITOR_HISTORY = 30;
  const clonePage = (page: LandingPage): LandingPage =>
    JSON.parse(JSON.stringify(page)) as LandingPage;

  const isDirty = useMemo(() => {
    if (!editing) return false;
    return JSON.stringify(editing) !== savedSnapshot;
  }, [editing, savedSnapshot]);

  const scrollPreviewToBlock = useCallback((blockId: string) => {
    if (!blockId) return;
    window.setTimeout(() => {
      const container = previewScrollRef.current;
      if (!container) return;
      const escaped =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(blockId)
          : blockId.replace(/"/g, '\\"');
      const target = container.querySelector<HTMLElement>(`[data-lp-block-id="${escaped}"]`);
      if (!target) return;
      const containerRect = container.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const nextTop =
        container.scrollTop +
        (targetRect.top - containerRect.top) -
        Math.max(24, (container.clientHeight - Math.min(targetRect.height, container.clientHeight)) / 2);
      container.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' });
    }, 60);
  }, []);

  const initializeEditorState = (nextPage: LandingPage, markClean: boolean) => {
    const cloned = clonePage(nextPage);
    setEditing(cloned);
    setSavedSnapshot(markClean ? JSON.stringify(cloned) : '');
    setHistoryPast([]);
    setHistoryFuture([]);
    lastHistoryPushRef.current = 0;
    const firstId = cloned.blocks[0]?.id || null;
    setExpandedBlockIds(firstId ? new Set([firstId]) : new Set());
    setSelectedBlockId(firstId);
    setDragBlockIndex(null);
    setDragOverIndex(null);
    setPendingLeaveEditor(false);
  };

  const openNew = () => {
    const fresh = createEmptyLandingPage(cmsUser?.uid || '');
    initializeEditorState(fresh, true);
    setIsNew(true);
    setOriginalSlug('');
    setSlugTouched(false);
    setSlugDraft(fresh.slug);
    setSlugAvailability('idle');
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
    initializeEditorState(page, true);
    setIsNew(false);
    setOriginalSlug(page.slug);
    setSlugTouched(true);
    setSlugDraft(page.slug);
    setSlugAvailability('idle');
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
    initializeEditorState(copy, false);
    setIsNew(true);
    setOriginalSlug('');
    setSlugTouched(true);
    setSlugDraft(copySlug);
    setSlugAvailability('idle');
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
      const cleanSlug = normalizeLandingSlug(slugDraft || editing.slug || editing.title);
      const target: LandingPage = {
        ...editing,
        slug: cleanSlug,
        id: cleanSlug,
        ...(nextStatus ? { status: nextStatus } : {}),
      };
      const saved = await saveLandingPage(target, {
        isNew,
        originalSlug: isNew ? undefined : originalSlug,
      });
      setEditing(saved);
      setSavedSnapshot(JSON.stringify(saved));
      setIsNew(false);
      setOriginalSlug(saved.slug);
      setSlugDraft(saved.slug);
      setSlugAvailability('idle');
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
  handleSaveRef.current = handleSave;

  // Debounced live availability check for Editor slug field
  useEffect(() => {
    if (!editing) return;
    const clean = normalizeLandingSlug(slugDraft);
    if (!clean) {
      setSlugAvailability('idle');
      return;
    }
    if (!isNew && originalSlug && clean === normalizeLandingSlug(originalSlug)) {
      setSlugAvailability('idle');
      return;
    }
    let cancelled = false;
    setSlugAvailability('checking');
    const timer = window.setTimeout(() => {
      void checkLandingSlugAvailable(clean, isNew ? undefined : originalSlug).then((ok) => {
        if (!cancelled) setSlugAvailability(ok ? 'available' : 'taken');
      });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [slugDraft, editing, isNew, originalSlug]);

  // Debounced live availability check for Inline List Card slug editor
  const inlineSourceSlug = inlineSlugState?.sourceSlug || '';
  const inlineMode = inlineSlugState?.mode || 'edit';
  const inlineDraft = inlineSlugState?.draft || '';
  useEffect(() => {
    if (!inlineSourceSlug) return;
    const clean = normalizeLandingSlug(inlineDraft);
    if (!clean) {
      setInlineSlugState((prev) => (prev ? { ...prev, availability: 'idle' } : prev));
      return;
    }
    if (inlineMode === 'edit' && clean === normalizeLandingSlug(inlineSourceSlug)) {
      setInlineSlugState((prev) => (prev ? { ...prev, availability: 'idle' } : prev));
      return;
    }
    let cancelled = false;
    setInlineSlugState((prev) => (prev ? { ...prev, availability: 'checking' } : prev));
    const timer = window.setTimeout(() => {
      void checkLandingSlugAvailable(
        clean,
        inlineMode === 'edit' ? inlineSourceSlug : undefined
      ).then((ok) => {
        if (!cancelled) {
          setInlineSlugState((prev) =>
            prev ? { ...prev, availability: ok ? 'available' : 'taken' } : prev
          );
        }
      });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [inlineSourceSlug, inlineMode, inlineDraft]);

  const handleOpenInlineSlug = (page: LandingPage, mode: 'edit' | 'new') => {
    const defaultDraft =
      mode === 'edit'
        ? page.slug
        : normalizeLandingSlug(`${page.slug}-v2`);
    setInlineSlugState({
      sourceSlug: page.slug,
      mode,
      draft: defaultDraft,
      busy: false,
      error: null,
      availability: 'idle',
    });
    setListNotice(null);
  };

  const handleSubmitInlineSlug = async (page: LandingPage) => {
    if (!inlineSlugState || inlineSlugState.busy) return;
    const clean = normalizeLandingSlug(inlineSlugState.draft);
    if (!clean) {
      setInlineSlugState((prev) =>
        prev ? { ...prev, error: 'Please enter a URL slug (letters, numbers, and hyphens).' } : prev
      );
      return;
    }
    if (inlineSlugState.mode === 'edit' && clean === page.slug) {
      setInlineSlugState(null);
      return;
    }
    setInlineSlugState((prev) => (prev ? { ...prev, busy: true, error: null } : prev));
    try {
      if (inlineSlugState.mode === 'edit') {
        const updated = await renameLandingPageSlug(page, clean);
        await loadPages();
        setInlineSlugState(null);
        setListNotice({
          type: 'ok',
          text: `URL updated to ${buildLandingPageUrl(updated.slug)} (content & stats preserved).`,
        });
      } else {
        const created = await cloneLandingPageWithSlug(page, clean, {
          status: page.status,
        });
        await loadPages();
        setInlineSlugState(null);
        setListNotice({
          type: 'ok',
          text: `Created new URL ${buildLandingPageUrl(created.slug)} — original /lp/${page.slug} stays live.`,
        });
      }
    } catch (err) {
      setInlineSlugState((prev) =>
        prev
          ? {
              ...prev,
              busy: false,
              error: err instanceof Error ? err.message : 'Could not update URL slug.',
            }
          : prev
      );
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

  const updateEditingWithHistory = (
    updater: (prev: LandingPage) => LandingPage,
    options?: { coalesce?: boolean },
  ) => {
    const prev = editingRef.current;
    if (!prev) return;
    const next = updater(prev);
    if (next === prev) return;
    const now = Date.now();
    const shouldCoalesce = Boolean(options?.coalesce) && now - lastHistoryPushRef.current < 800;
    if (!shouldCoalesce) {
      const snapshot = clonePage(prev);
      setHistoryPast((past) => [...past.slice(-(MAX_EDITOR_HISTORY - 1)), snapshot]);
      setHistoryFuture([]);
    }
    lastHistoryPushRef.current = now;
    setEditing(next);
  };

  const handleUndo = useCallback(() => {
    const current = editingRef.current;
    if (!current || historyPast.length === 0) return;
    const previous = historyPast[historyPast.length - 1];
    setHistoryPast((past) => past.slice(0, -1));
    setHistoryFuture((future) => [clonePage(current), ...future.slice(0, MAX_EDITOR_HISTORY - 1)]);
    lastHistoryPushRef.current = 0;
    setEditing(clonePage(previous));
  }, [historyPast]);

  const handleRedo = useCallback(() => {
    const current = editingRef.current;
    if (!current || historyFuture.length === 0) return;
    const next = historyFuture[0];
    setHistoryFuture((future) => future.slice(1));
    setHistoryPast((past) => [...past.slice(-(MAX_EDITOR_HISTORY - 1)), clonePage(current)]);
    lastHistoryPushRef.current = 0;
    setEditing(clonePage(next));
  }, [historyFuture]);

  // Warn before closing tab with unsaved edits
  useEffect(() => {
    if (!editing || !isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [editing, isDirty]);

  // Keyboard shortcuts: Cmd/Ctrl+S to save, Cmd/Ctrl+Z & Cmd/Ctrl+Shift+Z / Ctrl+Y for undo/redo
  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        if (!savingRef.current) {
          void handleSaveRef.current();
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      const isFormField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isFormField) return;
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editing, handleUndo, handleRedo]);

  const requestLeaveEditor = () => {
    if (isDirty) {
      setPendingLeaveEditor(true);
      return;
    }
    setEditing(null);
  };

  const switchActiveVariant = (nextVariant: LandingVariantKey) => {
    setActiveVariant(nextVariant);
    setDragBlockIndex(null);
    setDragOverIndex(null);
    if (!editing) return;
    const blocks =
      nextVariant === 'B' && editing.abTest ? editing.abTest.blocksB : editing.blocks;
    const firstId = blocks[0]?.id || null;
    if (firstId) {
      setSelectedBlockId(firstId);
      setExpandedBlockIds((prev) => {
        const hasAnyVisible = blocks.some((b) => prev.has(b.id));
        if (hasAnyVisible) return prev;
        return new Set([...prev, firstId]);
      });
    }
  };

  const mutateActiveBlocks = (
    updater: (blocks: LandingPageBlock[]) => LandingPageBlock[],
    options?: { coalesce?: boolean },
  ) => {
    updateEditingWithHistory((prev) => {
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
    }, options);
  };

  const updateActiveTheme = (nextTheme: LandingPageTheme) => {
    updateEditingWithHistory(
      (prev) => {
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
      },
      { coalesce: true },
    );
  };

  const updateBlock = (id: string, next: LandingPageBlock) => {
    mutateActiveBlocks((blocks) => blocks.map((b) => (b.id === id ? next : b)), { coalesce: true });
  };

  const moveBlock = (index: number, direction: 'up' | 'down') => {
    let movedId = '';
    mutateActiveBlocks((blocks) => {
      const target = direction === 'up' ? index - 1 : index + 1;
      if (target < 0 || target >= blocks.length) return blocks;
      const next = [...blocks];
      const [item] = next.splice(index, 1);
      movedId = item.id;
      next.splice(target, 0, item);
      return next;
    });
    if (movedId) {
      setSelectedBlockId(movedId);
      scrollPreviewToBlock(movedId);
    }
  };

  const reorderBlock = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
    let movedId = '';
    mutateActiveBlocks((blocks) => {
      if (fromIndex >= blocks.length || toIndex >= blocks.length) return blocks;
      const next = [...blocks];
      const [item] = next.splice(fromIndex, 1);
      movedId = item.id;
      next.splice(toIndex, 0, item);
      return next;
    });
    if (movedId) {
      setSelectedBlockId(movedId);
      scrollPreviewToBlock(movedId);
    }
  };

  const duplicateBlock = (index: number) => {
    let newId = '';
    mutateActiveBlocks((blocks) => {
      if (blocks.length >= MAX_LANDING_BLOCKS) return blocks;
      const clone = JSON.parse(JSON.stringify(blocks[index])) as LandingPageBlock;
      clone.id = makeBlockId(clone.type);
      newId = clone.id;
      const next = [...blocks];
      next.splice(index + 1, 0, clone);
      return next;
    });
    if (newId) {
      setExpandedBlockIds((prev) => new Set([...prev, newId]));
      setSelectedBlockId(newId);
      scrollPreviewToBlock(newId);
    }
  };

  const removeBlock = (id: string) => {
    mutateActiveBlocks((blocks) => blocks.filter((b) => b.id !== id));
    setExpandedBlockIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setSelectedBlockId((curr) => (curr === id ? null : curr));
  };

  const addBlock = (type: LandingBlockType) => {
    const newBlock = createDefaultLandingBlock(type);
    let added = false;
    mutateActiveBlocks((blocks) => {
      if (blocks.length >= MAX_LANDING_BLOCKS) return blocks;
      added = true;
      return [...blocks, newBlock];
    });
    if (added) {
      setExpandedBlockIds((prev) => new Set([...prev, newBlock.id]));
      setSelectedBlockId(newBlock.id);
      scrollPreviewToBlock(newBlock.id);
    }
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
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={requestLeaveEditor}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#DFD5CA] bg-white text-xs font-medium text-[#5E5751] hover:text-[#34312F] shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                All Pages
              </button>
              <div className="min-w-0 flex-1 max-w-md">
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="text"
                    value={editing.title}
                    onChange={(e) =>
                      updateEditingWithHistory(
                        (prev) => ({
                          ...prev,
                          title: e.target.value,
                          slug:
                            !slugTouched && isNew
                              ? normalizeLandingSlug(e.target.value)
                              : prev.slug,
                        }),
                        { coalesce: true },
                      )
                    }
                    placeholder="Untitled Landing Page"
                    aria-label="Landing page title"
                    maxLength={120}
                    className="font-serif text-lg sm:text-xl font-semibold text-[#34312F] bg-transparent border-b border-transparent hover:border-[#DFD5CA] focus:border-[#A56572] focus:outline-none truncate min-w-0 w-full max-w-[300px]"
                  />
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide shrink-0 ${
                      editing.status === 'published'
                        ? 'bg-[#E9F3EC] text-[#2D5F36]'
                        : 'bg-[#F5EFE6] text-[#6B4F1D]'
                    }`}
                  >
                    {editing.status}
                  </span>
                  <span
                    className={`hidden sm:inline-flex items-center gap-1 text-[10px] font-medium shrink-0 ${
                      isDirty ? 'text-[#9B5C1E]' : 'text-[#7B736C]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isDirty ? 'bg-[#C97B2E]' : 'bg-[#3A8F52]'
                      }`}
                    />
                    {isDirty ? 'Unsaved' : 'Saved'}
                  </span>
                </div>
                <p className="text-[11px] text-[#7B736C] truncate">
                  Direct link only: <span className="font-mono">{buildLandingPagePath(editing.slug)}</span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-full border border-[#DFD5CA] bg-white p-0.5">
                <button
                  type="button"
                  disabled={historyPast.length === 0}
                  onClick={handleUndo}
                  title="Undo (Ctrl/Cmd+Z)"
                  aria-label="Undo"
                  className="p-1.5 rounded-full text-[#5E5751] hover:bg-[#F5EFE9] hover:text-[#34312F] disabled:opacity-30 cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={historyFuture.length === 0}
                  onClick={handleRedo}
                  title="Redo (Ctrl/Cmd+Shift+Z)"
                  aria-label="Redo"
                  className="p-1.5 rounded-full text-[#5E5751] hover:bg-[#F5EFE9] hover:text-[#34312F] disabled:opacity-30 cursor-pointer"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </div>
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
                title="Save Draft (Ctrl/Cmd+S saves current status)"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#34312F] text-xs font-medium text-[#34312F] hover:bg-[#F5EFE9] disabled:opacity-60 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save Draft
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave('published')}
                title="Publish or update live page"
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
                    onClick={() => switchActiveVariant('A')}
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
                    onClick={() => switchActiveVariant('B')}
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
            {editorTab === 'content' && (() => {
              const allExpanded =
                activeBlocks.length > 0 && activeBlocks.every((b) => expandedBlockIds.has(b.id));
              return (
                <div className="space-y-3">
                  {activeBlocks.length > 0 && (
                    <div className="flex items-center justify-between gap-2 px-1">
                      <div className="text-[11px] text-[#7B736C]">
                        <span className="font-semibold text-[#34312F]">
                          {activeBlocks.length} {activeBlocks.length === 1 ? 'section' : 'sections'}
                        </span>
                        <span className="hidden sm:inline"> · Drag handle to reorder</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (allExpanded) {
                            setExpandedBlockIds((prev) => {
                              const next = new Set(prev);
                              for (const b of activeBlocks) next.delete(b.id);
                              return next;
                            });
                          } else {
                            setExpandedBlockIds((prev) => {
                              const next = new Set(prev);
                              for (const b of activeBlocks) next.add(b.id);
                              return next;
                            });
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#5E5751] hover:text-[#34312F] hover:border-[#C5B8AC] cursor-pointer"
                      >
                        {allExpanded ? (
                          <>
                            <FoldVertical className="w-3 h-3" />
                            Collapse all
                          </>
                        ) : (
                          <>
                            <UnfoldVertical className="w-3 h-3" />
                            Expand all
                          </>
                        )}
                      </button>
                    </div>
                  )}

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
                        expanded={expandedBlockIds.has(block.id)}
                        isSelected={selectedBlockId === block.id}
                        isDragging={dragBlockIndex === idx}
                        isDragOver={dragOverIndex === idx && dragBlockIndex !== null && dragBlockIndex !== idx}
                        onToggleExpand={() => {
                          setExpandedBlockIds((prev) => {
                            const next = new Set(prev);
                            const opening = !next.has(block.id);
                            if (opening) {
                              next.add(block.id);
                              scrollPreviewToBlock(block.id);
                            } else {
                              next.delete(block.id);
                            }
                            return next;
                          });
                        }}
                        onSelect={() => {
                          setSelectedBlockId(block.id);
                        }}
                        onDragStart={(e) => {
                          setDragBlockIndex(idx);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', String(idx));
                        }}
                        onDragOver={(e) => {
                          if (dragBlockIndex === null) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dragOverIndex !== idx) setDragOverIndex(idx);
                        }}
                        onDragLeave={() => {
                          if (dragOverIndex === idx) setDragOverIndex(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const rawFrom = e.dataTransfer.getData('text/plain');
                          const from = dragBlockIndex ?? (rawFrom ? Number.parseInt(rawFrom, 10) : -1);
                          if (Number.isInteger(from) && from >= 0 && from !== idx) {
                            reorderBlock(from, idx);
                          }
                          setDragBlockIndex(null);
                          setDragOverIndex(null);
                        }}
                        onDragEnd={() => {
                          setDragBlockIndex(null);
                          setDragOverIndex(null);
                        }}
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
                      <div className="mt-2 bg-white border border-[#EAE1D8] rounded-2xl p-3 grid grid-cols-1 sm:grid-cols-2 gap-2 shadow-sm">
                        {(Object.keys(BLOCK_META) as LandingBlockType[]).map((type) => {
                          const meta = BLOCK_META[type];
                          const BIcon = meta.icon;
                          return (
                            <button
                              key={type}
                              type="button"
                              onClick={() => addBlock(type)}
                              className="flex items-start gap-2.5 px-3 py-2.5 rounded-xl border border-[#EAE1D8] hover:border-[#A56572] hover:bg-[#FAF0F2] text-left transition-colors cursor-pointer"
                            >
                              <span className="w-7 h-7 rounded-lg bg-[#F4E8E5] text-[#A56572] flex items-center justify-center shrink-0 mt-0.5">
                                <BIcon className="w-3.5 h-3.5" />
                              </span>
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-[#34312F] truncate">
                                  {meta.label}
                                </div>
                                <div className="text-[11px] text-[#7B736C] leading-snug line-clamp-1">
                                  {meta.description}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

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
                {!isNew && (() => {
                  const m = getPageTotalMetrics(activeAbStat);
                  const latestLog = latestActivityBySlug[editing.slug];
                  const lastTs = Math.max(
                    extractTimestampMillis(latestLog?.createdAt),
                    extractTimestampMillis(activeAbStat?.updatedAt),
                    extractTimestampMillis(editing.updatedAt)
                  );
                  return (
                    <div className="grid grid-cols-3 gap-3 p-3.5 rounded-xl bg-[#FAF7F4] border border-[#EAE1D8]">
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-[#7B736C] font-medium flex items-center gap-1">
                          <Eye className="w-3 h-3" />
                          Views
                        </div>
                        <div className="font-serif text-2xl font-semibold text-[#34312F] mt-0.5 tabular-nums">
                          {m.views.toLocaleString()}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-[#7B736C] font-medium flex items-center gap-1">
                          <MousePointerClick className="w-3 h-3" />
                          Clicks
                        </div>
                        <div className="font-serif text-2xl font-semibold text-[#A56572] mt-0.5 tabular-nums">
                          {m.clicks.toLocaleString()}
                        </div>
                        {m.views > 0 && (
                          <div className="text-[10px] text-[#6E665F] tabular-nums">
                            {m.ctr.toFixed(1)}% CTR
                          </div>
                        )}
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-[#7B736C] font-medium flex items-center gap-1">
                          <Activity className="w-3 h-3" />
                          Activity
                        </div>
                        <div className="text-xs font-semibold text-[#34312F] mt-1.5">
                          {lastTs > 0 ? formatRelativeActivity(lastTs) : '—'}
                        </div>
                        <div className="text-[10px] text-[#6E665F] truncate capitalize">
                          {latestLog?.action || 'Saved'}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <div className="p-3.5 rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#34312F]">
                    <Lock className="w-3.5 h-3.5 text-[#A56572]" />
                    Private Shareable Campaign URL
                  </div>
                  <p className="text-[11px] text-[#6E665F] leading-relaxed">
                    Shareable links always use your custom domain (<strong className="text-[#34312F]">softlifepicks.com</strong>) and stay hidden from navigation, homepage, search, and sitemaps with <code className="text-[10px] bg-white px-1 py-0.5 rounded border border-[#EAE1D8]">noindex, nofollow</code>. Use <strong>Open Page</strong> above to preview on your current host before publishing your domain.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-white border border-[#DFD5CA] text-[11px] text-[#34312F] truncate">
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
                    <button
                      type="button"
                      onClick={() => {
                        settingsSlugInputRef.current?.focus();
                        settingsSlugInputRef.current?.select();
                      }}
                      className="px-2.5 py-2 rounded-lg border border-[#DFD5CA] bg-white text-[#34312F] text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer hover:bg-[#F5EFE9]"
                    >
                      <Pencil className="w-3 h-3" />
                      Edit Slug
                    </button>
                    {!isNew && (
                      <button
                        type="button"
                        onClick={() => handleDuplicate(editing)}
                        title="Create a new URL slug with a copy of this page"
                        className="px-2.5 py-2 rounded-lg border border-[#DFD5CA] bg-white text-[#34312F] text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer hover:bg-[#F5EFE9]"
                      >
                        <Plus className="w-3 h-3" />
                        New Slug
                      </button>
                    )}
                  </div>
                </div>

                <UtmLinkBuilderTool
                  compact
                  pages={pages}
                  affiliateLinks={affiliateLinks}
                  lockedLandingPage={{
                    slug: editing.slug || 'draft',
                    title: editing.title || 'Campaign Landing Page',
                    campaignLabel: editing.campaignLabel,
                    metaDescription: editing.metaDescription,
                    ogImage: editing.ogImage,
                  }}
                />

                <div>
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Landing Page Title
                  </label>
                  <input
                    type="text"
                    value={editing.title}
                    onChange={(e) => {
                      const nextTitle = e.target.value;
                      const nextAutoSlug =
                        isNew && !slugTouched
                          ? normalizeLandingSlug(nextTitle) || editing.slug
                          : editing.slug;
                      if (isNew && !slugTouched) {
                        setSlugDraft(nextAutoSlug);
                      }
                      setEditing({
                        ...editing,
                        title: nextTitle,
                        slug: nextAutoSlug,
                      });
                    }}
                    maxLength={180}
                    placeholder="Spring Skincare Routine Edit"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[11px] font-medium text-[#5E5751]">
                      Unique URL Slug
                    </label>
                    <div className="flex items-center gap-2">
                      {slugAvailability === 'checking' && (
                        <span className="text-[10px] text-[#7B736C] inline-flex items-center gap-1">
                          <Loader2 className="w-3 h-3 animate-spin" /> Checking...
                        </span>
                      )}
                      {slugAvailability === 'available' && (
                        <span className="text-[10px] font-medium text-[#2D5F36] inline-flex items-center gap-1">
                          <Check className="w-3 h-3" /> Available
                        </span>
                      )}
                      {slugAvailability === 'taken' && (
                        <span className="text-[10px] font-medium text-[#9E3535]">
                          Already in use
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const generated = normalizeLandingSlug(editing.title);
                          if (!generated) return;
                          setSlugTouched(true);
                          setSlugDraft(generated);
                          setEditing({ ...editing, slug: generated });
                        }}
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-[#A56572] hover:underline cursor-pointer"
                      >
                        <Wand2 className="w-3 h-3" />
                        From Title
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center rounded-lg border border-[#DFD5CA] bg-white overflow-hidden focus-within:border-[#A56572]">
                    <span className="px-2.5 py-2 text-xs text-[#7B736C] bg-[#FAF7F4] border-r border-[#EAE1D8] font-mono shrink-0">
                      softlifepicks.com/lp/
                    </span>
                    <input
                      ref={settingsSlugInputRef}
                      type="text"
                      value={slugDraft}
                      onChange={(e) => {
                        setSlugTouched(true);
                        const draft = sanitizeSlugDraft(e.target.value);
                        setSlugDraft(draft);
                        setEditing({
                          ...editing,
                          slug: normalizeLandingSlug(draft),
                        });
                      }}
                      onBlur={() => {
                        const clean = normalizeLandingSlug(slugDraft);
                        if (clean) {
                          setSlugDraft(clean);
                          setEditing({ ...editing, slug: clean });
                        }
                      }}
                      placeholder="spring-skincare-edit"
                      className="flex-1 min-w-0 px-3 py-2 text-xs font-mono text-[#34312F] focus:outline-none"
                    />
                  </div>
                  {!isNew && originalSlug && originalSlug !== editing.slug && editing.slug && (
                    <p className="mt-1 text-[11px] text-[#6B4F1D]">
                      Saving will move this page from <span className="font-mono">/lp/{originalSlug}</span> to <span className="font-mono">/lp/{editing.slug}</span> (view/click totals are carried over). Use <strong>New Slug</strong> above if you want to keep both URLs live.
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
                          onClick={() => switchActiveVariant('A')}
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
                          onClick={() => switchActiveVariant('B')}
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
                    <div className="inline-flex items-center gap-0.5 p-0.5 rounded-full border border-[#DFD5CA] bg-white">
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('desktop')}
                        title="Desktop preview"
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
                        onClick={() => setPreviewDevice('tablet')}
                        title="Tablet preview (768px)"
                        aria-label="Tablet preview"
                        className={`p-1.5 rounded-full cursor-pointer ${
                          previewDevice === 'tablet'
                            ? 'bg-[#34312F] text-white'
                            : 'text-[#7B736C] hover:text-[#34312F]'
                        }`}
                      >
                        <Tablet className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('mobile')}
                        title="Mobile preview (375px)"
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

                <div
                  ref={previewScrollRef}
                  className="p-3 bg-[#EFEAE4] flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain scroll-smooth touch-pan-y [-webkit-overflow-scrolling:touch] will-change-scroll"
                >
                  <div
                    className={`w-full mx-auto h-fit transition-[max-width] overflow-hidden rounded-xl shadow-md border border-black/10 touch-pan-y ${
                      previewDevice === 'mobile'
                        ? 'max-w-[375px]'
                        : previewDevice === 'tablet'
                          ? 'max-w-[768px]'
                          : 'max-w-full'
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

        <ConfirmDialog
          open={pendingLeaveEditor}
          title="Discard unsaved changes?"
          description="You have unsaved edits on this landing page. If you leave now, your latest changes will be lost."
          confirmLabel="Discard & Leave"
          cancelLabel="Keep Editing"
          destructive
          onConfirm={() => {
            setPendingLeaveEditor(false);
            setEditing(null);
          }}
          onCancel={() => setPendingLeaveEditor(false)}
        />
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
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowUtmBuilder((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
              showUtmBuilder
                ? 'bg-[#34312F] border-[#34312F] text-white'
                : 'bg-white border-[#DFD5CA] text-[#34312F] hover:border-[#A56572]'
            }`}
          >
            <Share2 className="w-3.5 h-3.5" />
            UTM Builder
          </button>
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#A56572] hover:bg-[#8E535F] text-white text-xs font-medium shadow-sm transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Landing Page
          </button>
        </div>
      </div>

      {/* Isolation notice + View / Click / Activity KPI summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-[#EAE1D8] rounded-2xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#7B736C] font-medium">
            Total Pages
          </div>
          <div className="font-serif text-3xl font-semibold text-[#34312F] mt-1 tabular-nums">
            {stats.total}
          </div>
          <div className="text-[11px] text-[#6E665F] mt-1 tabular-nums">
            {stats.published} live · {stats.drafts} draft{stats.drafts === 1 ? '' : 's'}
          </div>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-2xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#7B736C] font-medium flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5 text-[#7B736C]" />
            Total Views
          </div>
          <div className="font-serif text-3xl font-semibold text-[#34312F] mt-1 tabular-nums">
            {stats.totalViews.toLocaleString()}
          </div>
          <div className="text-[11px] text-[#6E665F] mt-1">
            Visitor sessions across live pages
          </div>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-2xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#7B736C] font-medium flex items-center gap-1.5">
            <MousePointerClick className="w-3.5 h-3.5 text-[#A56572]" />
            Total Clicks
          </div>
          <div className="font-serif text-3xl font-semibold text-[#A56572] mt-1 tabular-nums">
            {stats.totalClicks.toLocaleString()}
          </div>
          <div className="text-[11px] text-[#6E665F] mt-1 tabular-nums">
            {stats.totalViews > 0 ? `${stats.avgCtr.toFixed(1)}% avg CTR` : 'CTA & affiliate button clicks'}
          </div>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-2xl p-4">
          <div className="text-[11px] uppercase tracking-wider text-[#7B736C] font-medium flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-[#2D5F36]" />
            Activity
          </div>
          <div className="font-serif text-3xl font-semibold text-[#34312F] mt-1 tabular-nums">
            {activityLogs.length}
          </div>
          <div className="text-[11px] text-[#6E665F] mt-1">
            {stats.latestActivityAt ? `Last: ${formatRelativeActivity(stats.latestActivityAt)}` : 'No recent edits yet'}
          </div>
        </div>
      </div>

      {/* Visual UTM Link Builder & Social Preview */}
      {showUtmBuilder && (
        <UtmLinkBuilderTool
          pages={pages}
          affiliateLinks={affiliateLinks}
          onClose={() => setShowUtmBuilder(false)}
        />
      )}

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
          {listNotice && (
            <div
              className={`px-4 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                listNotice.type === 'ok'
                  ? 'bg-[#EEF6F0] border-[#C6DEC9] text-[#2D5F36]'
                  : 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
              }`}
            >
              <span>{listNotice.text}</span>
              <button
                type="button"
                onClick={() => setListNotice(null)}
                aria-label="Dismiss notice"
                className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {filteredPages.map((page) => {
            const url = buildLandingPageUrl(page.slug);
            const path = buildLandingPagePath(page.slug);
            const copied = copiedSlug === page.slug;
            const inlineActive = inlineSlugState?.sourceSlug === page.slug ? inlineSlugState : null;
            return (
              <div
                key={page.slug}
                className="bg-white border border-[#EAE1D8] rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:border-[#D3C6B8] transition-colors"
              >
                <div className="flex items-start gap-3.5 min-w-0 flex-1">
                  <div
                    className="w-11 h-11 rounded-xl border border-black/10 shrink-0 flex items-center justify-center"
                    style={{ backgroundColor: page.theme.bgColor }}
                  >
                    <span
                      className="w-4 h-4 rounded-full"
                      style={{ backgroundColor: page.theme.accentColor }}
                    />
                  </div>
                  <div className="min-w-0 space-y-1 flex-1">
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
                      <button
                        type="button"
                        onClick={() => handleOpenInlineSlug(page, 'edit')}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#DFD5CA] bg-white text-[10.5px] font-medium text-[#5E5751] hover:text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
                      >
                        <Pencil className="w-2.5 h-2.5" />
                        Edit URL
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenInlineSlug(page, 'new')}
                        title="Create a new URL slug using a copy of this page"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#DFD5CA] bg-white text-[10.5px] font-medium text-[#5E5751] hover:text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
                      >
                        <Plus className="w-2.5 h-2.5" />
                        New Slug
                      </button>
                      <span className="text-[11px] text-[#7B736C]">
                        {page.blocks.length} section{page.blocks.length === 1 ? '' : 's'}
                      </span>
                      <span className="text-[11px] text-[#7B736C]">
                        {page.hideSiteChrome ? 'Standalone layout' : 'Includes site header/footer'}
                      </span>
                    </div>

                    {inlineActive && (
                      <div className="mt-2 p-3 rounded-xl bg-[#FAF7F4] border border-[#DFD5CA] space-y-2 max-w-xl">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#34312F]">
                            {inlineActive.mode === 'edit'
                              ? 'Change URL Slug (moves this page)'
                              : 'Add New URL Slug (keeps original live)'}
                          </span>
                          <div className="flex items-center gap-2 text-[10px]">
                            {inlineActive.availability === 'checking' && (
                              <span className="text-[#7B736C] inline-flex items-center gap-1">
                                <Loader2 className="w-3 h-3 animate-spin" /> Checking...
                              </span>
                            )}
                            {inlineActive.availability === 'available' && (
                              <span className="text-[#2D5F36] font-medium inline-flex items-center gap-1">
                                <Check className="w-3 h-3" /> Available
                              </span>
                            )}
                            {inlineActive.availability === 'taken' && (
                              <span className="text-[#9E3535] font-medium">Already in use</span>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                          <div className="flex items-center flex-1 min-w-0 rounded-lg border border-[#DFD5CA] bg-white overflow-hidden focus-within:border-[#A56572]">
                            <span className="px-2 py-1.5 text-[11px] text-[#7B736C] bg-[#F5EFE9] border-r border-[#EAE1D8] font-mono shrink-0">
                              /lp/
                            </span>
                            <input
                              type="text"
                              autoFocus
                              value={inlineActive.draft}
                              onChange={(e) =>
                                setInlineSlugState((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        draft: sanitizeSlugDraft(e.target.value),
                                        error: null,
                                      }
                                    : prev
                                )
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleSubmitInlineSlug(page);
                                } else if (e.key === 'Escape') {
                                  setInlineSlugState(null);
                                }
                              }}
                              placeholder="new-campaign-slug"
                              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono text-[#34312F] focus:outline-none"
                            />
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={inlineActive.busy || inlineActive.availability === 'taken'}
                              onClick={() => void handleSubmitInlineSlug(page)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#34312F] text-white text-xs font-medium hover:bg-[#4B4643] disabled:opacity-50 cursor-pointer"
                            >
                              {inlineActive.busy ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Check className="w-3 h-3" />
                              )}
                              {inlineActive.mode === 'edit' ? 'Save URL' : 'Create URL'}
                            </button>
                            <button
                              type="button"
                              disabled={inlineActive.busy}
                              onClick={() => setInlineSlugState(null)}
                              className="px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#5E5751] hover:bg-[#F5EFE9] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                        {inlineActive.error && (
                          <p className="text-[11px] text-[#9E3535]">{inlineActive.error}</p>
                        )}
                      </div>
                    )}

                    {/* Per-Page View, Click & Activity Strip */}
                    {(() => {
                      const pageMetrics = getPageTotalMetrics(abStatsMap[page.slug]);
                      const latestLog = latestActivityBySlug[page.slug];
                      const logMs = extractTimestampMillis(latestLog?.createdAt);
                      const statMs = extractTimestampMillis(abStatsMap[page.slug]?.updatedAt);
                      const pageMs = extractTimestampMillis(page.updatedAt);
                      const latestMs = Math.max(logMs, statMs, pageMs);
                      const activityLabel =
                        statMs >= logMs && statMs >= pageMs && statMs > 0
                          ? `Visitor ${formatRelativeActivity(statMs)}`
                          : latestLog
                          ? `${latestLog.action.replace(/^./, (c) => c.toUpperCase())} · ${formatRelativeActivity(logMs)}`
                          : latestMs > 0
                          ? `Updated ${formatRelativeActivity(latestMs)}`
                          : 'No activity yet';

                      return (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1.5 text-[11px] text-[#5E5751]">
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Eye className="w-3.5 h-3.5 text-[#7B736C]" />
                            <strong className="font-semibold text-[#34312F]">
                              {pageMetrics.views.toLocaleString()}
                            </strong>{' '}
                            view{pageMetrics.views === 1 ? '' : 's'}
                          </span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <MousePointerClick className="w-3.5 h-3.5 text-[#A56572]" />
                            <strong className="font-semibold text-[#34312F]">
                              {pageMetrics.clicks.toLocaleString()}
                            </strong>{' '}
                            click{pageMetrics.clicks === 1 ? '' : 's'}
                            {pageMetrics.views > 0 && (
                              <span className="text-[#7B736C]">
                                ({pageMetrics.ctr.toFixed(1)}% CTR)
                              </span>
                            )}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[#6E665F] min-w-0 truncate max-w-[260px]">
                            <Activity className="w-3.5 h-3.5 text-[#2D5F36] shrink-0" />
                            <span className="truncate">{activityLabel}</span>
                          </span>
                          {page.abTest && abStatsMap[page.slug] && (() => {
                            const m = computeAbTestMetrics(abStatsMap[page.slug]);
                            if (m.totalViews === 0) return null;
                            return (
                              <span className="text-[#7A3F4B] font-medium tabular-nums">
                                A {formatPercent(m.cvrA)} · B {formatPercent(m.cvrB)}
                              </span>
                            );
                          })()}
                        </div>
                      );
                    })()}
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

      {/* Recent Landing Page Activity Feed */}
      <div className="bg-white border border-[#EAE1D8] rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#EAE1D8] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#A56572]" />
            <h2 className="font-serif text-lg font-semibold text-[#34312F]">
              Recent Activity
            </h2>
            <span className="text-[11px] text-[#7B736C] tabular-nums">
              ({activityLogs.length})
            </span>
          </div>
          <div className="flex items-center gap-2">
            {activityLogs.length > 6 && (
              <button
                type="button"
                onClick={() => setShowAllActivity((v) => !v)}
                className="text-[11px] font-medium text-[#7A3F4B] hover:text-[#34312F] cursor-pointer"
              >
                {showAllActivity ? 'Show less' : `Show all (${activityLogs.length})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadPages()}
              disabled={loading}
              aria-label="Refresh landing page metrics and activity"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#5E5751] hover:text-[#34312F] disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {activityLogs.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-[#7B736C]">
            No landing page activity recorded yet. Edits, publishes, resets, and deletions appear here automatically.
          </div>
        ) : (
          <div className="divide-y divide-[#F0E8E0]">
            {(showAllActivity ? activityLogs : activityLogs.slice(0, 6)).map((entry) => (
              <div
                key={entry.id}
                className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-[#FCF9F6] transition-colors"
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#A56572] shrink-0" />
                  <span className="font-medium text-[#34312F] capitalize">
                    {entry.action}
                  </span>
                  {entry.targetTitle && (
                    <span className="text-[#6E665F] truncate max-w-[360px]">
                      {entry.targetTitle}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 text-[11px] text-[#7B736C] shrink-0">
                  <span className="truncate max-w-[160px]">{entry.actorName}</span>
                  <span className="tabular-nums">{formatRelativeActivity(entry.createdAt)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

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
