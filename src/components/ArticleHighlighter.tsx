import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bookmark,
  Check,
  Copy,
  Highlighter,
  MessageSquare,
  Share2,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  HIGHLIGHT_COLOR_MAP,
  HIGHLIGHT_PALETTE,
  HIGHLIGHTABLE_CONTAINER_SELECTOR,
  applyInlineHighlights,
  clearAllPageHighlights,
  resolveNearestSectionInfo,
  type HighlightColor,
  type SavedPassage,
  type SavedPassagePatch,
} from '../lib/passageHighlights';
import { HighlightTagEditor } from './HighlightTagEditor';

interface FloatingPosition {
  top: number;
  left: number;
  placeBelow: boolean;
}

interface PendingSelection {
  text: string;
  sectionId?: string;
  sectionLabel?: string;
  pos: FloatingPosition;
}

interface ActiveHighlightPopover {
  highlight: SavedPassage;
  pos: FloatingPosition;
}

function computeFloatingPosition(rect: DOMRect, estimatedWidth: number): FloatingPosition {
  const margin = 12;
  const rawLeft = rect.left + rect.width / 2;
  const clampedLeft = Math.max(
    estimatedWidth / 2 + margin,
    Math.min(window.innerWidth - estimatedWidth / 2 - margin, rawLeft)
  );
  const placeBelow = rect.top < 76;
  const top = placeBelow ? rect.bottom + 10 : rect.top - 10;
  return { top, left: clampedLeft, placeBelow };
}

interface ArticleHighlighterOverlayProps {
  articleRef: React.RefObject<HTMLElement | null>;
  contentKey?: string;
  highlights: SavedPassage[];
  onAddHighlight: (input: {
    text: string;
    color: HighlightColor;
    bookmarked?: boolean;
    sectionId?: string;
    sectionLabel?: string;
  }) => void;
  onUpdateHighlight: (id: string, patch: SavedPassagePatch) => void;
  onRemoveHighlight: (id: string) => void;
  onShareHighlight?: (highlight: SavedPassage) => void;
}

function getBestSelectionRect(range: Range): DOMRect | null {
  const direct = range.getBoundingClientRect();
  if (direct && (direct.width > 0 || direct.height > 0)) {
    return direct;
  }
  const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0 || r.height > 0);
  if (rects.length > 0) {
    return rects[0];
  }
  return null;
}

export function ArticleHighlighterOverlay({
  articleRef,
  contentKey,
  highlights,
  onAddHighlight,
  onUpdateHighlight,
  onRemoveHighlight,
  onShareHighlight,
}: ArticleHighlighterOverlayProps) {
  const [pending, setPending] = useState<PendingSelection | null>(null);
  const [activePopover, setActivePopover] = useState<ActiveHighlightPopover | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [editingNote, setEditingNote] = useState(false);
  const [editingTags, setEditingTags] = useState(false);
  const [copiedSelection, setCopiedSelection] = useState(false);
  const [copiedActive, setCopiedActive] = useState(false);
  const [lastColor, setLastColor] = useState<HighlightColor>('blush');
  const [savedToast, setSavedToast] = useState<{ color: HighlightColor; bookmarked: boolean } | null>(
    null
  );

  const toolbarRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<number | undefined>(undefined);

  // Sync inline <mark> highlights into article DOM safely (including after async content loads)
  useEffect(() => {
    const root = articleRef.current;
    applyInlineHighlights(root, highlights);
    return () => {
      clearAllPageHighlights(root);
    };
  }, [articleRef, highlights, contentKey]);

  useEffect(() => {
    return () => {
      window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Keep active popover synced if highlight is updated externally (e.g. from right rail)
  useEffect(() => {
    setActivePopover((prev) => {
      if (!prev) return null;
      const updated = highlights.find((h) => h.id === prev.highlight.id);
      if (!updated) return null;
      return updated === prev.highlight ? prev : { ...prev, highlight: updated };
    });
  }, [highlights]);

  const clearSelectionToolbar = useCallback(() => {
    setPending(null);
    setCopiedSelection(false);
  }, []);

  const inspectSelection = useCallback(() => {
    const root = articleRef.current;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      clearSelectionToolbar();
      return;
    }

    const rawText = sel.toString().replace(/\s+/g, ' ').trim();
    if (rawText.length < 3 || rawText.length > 600) {
      clearSelectionToolbar();
      return;
    }

    const range = sel.getRangeAt(0);
    const startEl =
      range.startContainer.nodeType === Node.ELEMENT_NODE
        ? (range.startContainer as Element)
        : range.startContainer.parentElement;
    const endEl =
      range.endContainer.nodeType === Node.ELEMENT_NODE
        ? (range.endContainer as Element)
        : range.endContainer.parentElement;

    if (!startEl || !endEl) {
      clearSelectionToolbar();
      return;
    }

    if (startEl.closest('button, input, textarea, select, [contenteditable="true"], a[role="button"]')) {
      clearSelectionToolbar();
      return;
    }

    // Never show inside comments/admin/drawer
    if (
      startEl.closest('#comments, aside, nav, header a, [role="dialog"], [role="toolbar"]')
    ) {
      clearSelectionToolbar();
      return;
    }

    const startContainer = startEl.closest(HIGHLIGHTABLE_CONTAINER_SELECTOR);
    const endContainer = endEl.closest(HIGHLIGHTABLE_CONTAINER_SELECTOR);
    const isTripleClickBoundary =
      Boolean(startContainer) &&
      range.endOffset === 0 &&
      Boolean(root && (root.contains(endEl) || endEl.contains(root)));

    if (!startContainer || (!endContainer && !isTripleClickBoundary)) {
      clearSelectionToolbar();
      return;
    }

    const isInsideArticle = Boolean(root && root.contains(startContainer));
    const isExplicitHighlightable = Boolean(
      startContainer.matches('[data-slp-highlightable="true"]')
    );
    if (!isInsideArticle && !isExplicitHighlightable) {
      clearSelectionToolbar();
      return;
    }

    const rect = getBestSelectionRect(range);
    if (!rect) {
      clearSelectionToolbar();
      return;
    }

    const { sectionId, sectionLabel } = resolveNearestSectionInfo(
      range.startContainer,
      root
    );
    const resolvedLabel =
      sectionLabel ||
      (startContainer.getAttribute('data-slp-section-label') || undefined);

    setActivePopover(null);
    setEditingNote(false);
    setEditingTags(false);
    setCopiedSelection(false);
    setPending({
      text: rawText,
      sectionId,
      sectionLabel: resolvedLabel,
      pos: computeFloatingPosition(rect, 252),
    });
  }, [articleRef, clearSelectionToolbar]);

  // Listen for text selection completion across mouse, touch, keyboard, and selection handles
  useEffect(() => {
    let timer: number | undefined;
    let rafId = 0;

    const scheduleInspect = (delay = 60) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(inspectSelection, delay);
    };

    const handlePointerUp = (e: Event) => {
      const target = e.target as Node | null;
      if (target && toolbarRef.current?.contains(target)) return;
      if (target && popoverRef.current?.contains(target)) return;
      scheduleInspect(50);
    };

    const handleSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        // Keep toolbar briefly if user clicked inside it
        return;
      }
      scheduleInspect(160);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearSelectionToolbar();
        setActivePopover(null);
        setEditingNote(false);
        setEditingTags(false);
        return;
      }
      if (e.shiftKey || e.key === 'a' || e.key === 'A') {
        scheduleInspect(50);
      }
    };

    const handleScroll = () => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
          const rect = getBestSelectionRect(sel.getRangeAt(0));
          if (rect && rect.bottom > 0 && rect.top < window.innerHeight) {
            setPending((prev) => {
              if (!prev) return null;
              const nextPos = computeFloatingPosition(rect, 252);
              if (
                Math.abs(prev.pos.top - nextPos.top) < 1 &&
                Math.abs(prev.pos.left - nextPos.left) < 1 &&
                prev.pos.placeBelow === nextPos.placeBelow
              ) {
                return prev;
              }
              return { ...prev, pos: nextPos };
            });
          } else {
            clearSelectionToolbar();
          }
        }
        setActivePopover(null);
        setEditingNote(false);
        setEditingTags(false);
      });
    };

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (toolbarRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      const targetEl = target instanceof Element ? target : null;
      if (!targetEl?.closest('mark[data-slp-highlight-id]')) {
        setActivePopover(null);
        setEditingNote(false);
        setEditingTags(false);
      }
    };

    document.addEventListener('pointerup', handlePointerUp);
    document.addEventListener('mouseup', handlePointerUp);
    document.addEventListener('touchend', handlePointerUp, { passive: true });
    document.addEventListener('selectionchange', handleSelectionChange);
    document.addEventListener('keyup', handleKeyUp);
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('pointerup', handlePointerUp);
      document.removeEventListener('mouseup', handlePointerUp);
      document.removeEventListener('touchend', handlePointerUp);
      document.removeEventListener('selectionchange', handleSelectionChange);
      document.removeEventListener('keyup', handleKeyUp);
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('scroll', handleScroll);
    };
  }, [inspectSelection, clearSelectionToolbar]);

  // Click / Enter on inline <mark> (in article body or highlighted intro) opens quick edit popover
  useEffect(() => {
    const openForMark = (mark: Element) => {
      const id = mark.getAttribute('data-slp-highlight-id');
      if (!id) return;
      const match = highlights.find((h) => h.id === id);
      if (!match) return;
      const rect = mark.getBoundingClientRect();
      clearSelectionToolbar();
      setDraftNote(match.note || '');
      setEditingNote(false);
      setEditingTags(false);
      setCopiedActive(false);
      setActivePopover({
        highlight: match,
        pos: computeFloatingPosition(rect, 318),
      });
    };

    const handleClick = (e: MouseEvent) => {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim().length >= 3) return;
      const mark = (e.target as Element | null)?.closest('mark[data-slp-highlight-id]');
      if (!mark) return;
      const root = articleRef.current;
      const inAllowedScope =
        Boolean(root && root.contains(mark)) ||
        Boolean(mark.closest('[data-slp-highlightable="true"]'));
      if (!inAllowedScope) return;
      e.preventDefault();
      openForMark(mark);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const mark = (e.target as Element | null)?.closest('mark[data-slp-highlight-id]');
      if (!mark) return;
      const root = articleRef.current;
      const inAllowedScope =
        Boolean(root && root.contains(mark)) ||
        Boolean(mark.closest('[data-slp-highlightable="true"]'));
      if (!inAllowedScope) return;
      e.preventDefault();
      openForMark(mark);
    };

    document.addEventListener('click', handleClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('click', handleClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [articleRef, highlights, clearSelectionToolbar]);

  const handleSaveSelection = (color: HighlightColor, bookmarked = false) => {
    if (!pending) return;
    setLastColor(color);
    onAddHighlight({
      text: pending.text,
      color,
      bookmarked,
      sectionId: pending.sectionId,
      sectionLabel: pending.sectionLabel,
    });
    window.getSelection()?.removeAllRanges();
    clearSelectionToolbar();
    setSavedToast({ color, bookmarked });
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setSavedToast(null), 2200);
  };

  const handleCopyText = async (text: string, setFlag: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      setFlag(true);
      window.setTimeout(() => setFlag(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const handleSaveNote = () => {
    if (!activePopover) return;
    onUpdateHighlight(activePopover.highlight.id, { note: draftNote.trim() });
    setEditingNote(false);
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <>
      {pending && (
        <div
          ref={toolbarRef}
          role="toolbar"
          aria-label="Highlight and bookmark selected passage"
          onMouseDown={(e) => e.preventDefault()}
          style={{
            position: 'fixed',
            top: `${pending.pos.top}px`,
            left: `${pending.pos.left}px`,
            transform: pending.pos.placeBelow ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
            zIndex: 80,
          }}
          className="flex items-center gap-1.5 px-2.5 py-2 rounded-full bg-[#2E2926] text-white border border-white/10 shadow-xl"
        >
          <span className="flex items-center gap-1 pr-1.5 border-r border-white/15">
            {HIGHLIGHT_PALETTE.map((swatch) => (
              <button
                key={swatch.id}
                type="button"
                onClick={() => handleSaveSelection(swatch.id, false)}
                title={`Highlight in ${swatch.label}`}
                aria-label={`Highlight in ${swatch.label}`}
                className={`w-5 h-5 rounded-full border transition-transform hover:scale-115 cursor-pointer ${swatch.swatchClass}`}
              />
            ))}
          </span>

          <button
            type="button"
            onClick={() => handleSaveSelection(lastColor, true)}
            title="Highlight & bookmark passage"
            aria-label="Highlight and bookmark passage"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium hover:bg-white/12 transition-colors cursor-pointer"
          >
            <Bookmark className="w-3.5 h-3.5 text-[#F2B7C0]" strokeWidth={1.9} />
            <span>Save</span>
          </button>

          <button
            type="button"
            onClick={() => handleCopyText(pending.text, setCopiedSelection)}
            title="Copy selected quote"
            aria-label="Copy selected quote"
            className="p-1.5 rounded-full hover:bg-white/12 transition-colors cursor-pointer"
          >
            {copiedSelection ? (
              <Check className="w-3.5 h-3.5 text-[#9EE2A8]" strokeWidth={2} />
            ) : (
              <Copy className="w-3.5 h-3.5 text-white/85" strokeWidth={1.8} />
            )}
          </button>
        </div>
      )}

      {activePopover && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label="Edit saved highlight"
          style={{
            position: 'fixed',
            top: `${activePopover.pos.top}px`,
            left: `${activePopover.pos.left}px`,
            transform: activePopover.pos.placeBelow
              ? 'translate(-50%, 0)'
              : 'translate(-50%, -100%)',
            zIndex: 80,
          }}
          className="w-[318px] rounded-2xl bg-[#FFFDFA] border border-[#E2D6CB] p-3.5 shadow-xl space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {HIGHLIGHT_PALETTE.map((swatch) => {
                const isActive = activePopover.highlight.color === swatch.id;
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    onClick={() =>
                      onUpdateHighlight(activePopover.highlight.id, { color: swatch.id })
                    }
                    title={`Switch to ${swatch.label}`}
                    aria-label={`Switch highlight color to ${swatch.label}`}
                    className={`w-5 h-5 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                      swatch.swatchClass
                    } ${isActive ? 'ring-2 ring-offset-1 ring-[#A56572]' : ''}`}
                  />
                );
              })}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  onUpdateHighlight(activePopover.highlight.id, {
                    bookmarked: !activePopover.highlight.bookmarked,
                  })
                }
                aria-pressed={activePopover.highlight.bookmarked}
                title={
                  activePopover.highlight.bookmarked ? 'Remove bookmark' : 'Bookmark passage'
                }
                aria-label={
                  activePopover.highlight.bookmarked ? 'Remove bookmark' : 'Bookmark passage'
                }
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                  activePopover.highlight.bookmarked
                    ? 'bg-[#F4E8E5] text-[#A56572]'
                    : 'text-[#6B645E] hover:bg-[#F4ECE7]'
                }`}
              >
                <Bookmark
                  className={`w-3.5 h-3.5 ${
                    activePopover.highlight.bookmarked ? 'fill-current' : ''
                  }`}
                  strokeWidth={1.8}
                />
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingTags((prev) => !prev);
                  setEditingNote(false);
                }}
                aria-pressed={editingTags}
                title="Manage collection tags"
                aria-label="Manage collection tags"
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                  editingTags || (activePopover.highlight.tags?.length || 0) > 0
                    ? 'bg-[#F4E8E5] text-[#A56572]'
                    : 'text-[#6B645E] hover:bg-[#F4ECE7]'
                }`}
              >
                <Tag className="w-3.5 h-3.5" strokeWidth={1.8} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingNote((prev) => !prev);
                  setEditingTags(false);
                }}
                title="Add or edit note"
                aria-label="Add or edit note"
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                  editingNote || activePopover.highlight.note
                    ? 'bg-[#F4ECE7] text-[#34312F]'
                    : 'text-[#6B645E] hover:bg-[#F4ECE7]'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.8} />
              </button>
              <button
                type="button"
                onClick={() =>
                  handleCopyText(activePopover.highlight.text, setCopiedActive)
                }
                title="Copy quote"
                aria-label="Copy quote"
                className="p-1.5 rounded-full text-[#6B645E] hover:bg-[#F4ECE7] transition-colors cursor-pointer"
              >
                {copiedActive ? (
                  <Check className="w-3.5 h-3.5 text-[#2D5F36]" strokeWidth={2} />
                ) : (
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.8} />
                )}
              </button>
              {onShareHighlight && (
                <button
                  type="button"
                  onClick={() => {
                    const target = activePopover.highlight;
                    setActivePopover(null);
                    setEditingNote(false);
                    setEditingTags(false);
                    onShareHighlight(target);
                  }}
                  title="Citation card & share"
                  aria-label="View citation card and share"
                  className="p-1.5 rounded-full text-[#A56572] hover:bg-[#F4E8E5] transition-colors cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" strokeWidth={1.8} />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onRemoveHighlight(activePopover.highlight.id);
                  setActivePopover(null);
                  setEditingNote(false);
                  setEditingTags(false);
                }}
                title="Remove highlight"
                aria-label="Remove highlight"
                className="p-1.5 rounded-full text-[#8B4D42] hover:bg-[#F9EAE8] transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.8} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setActivePopover(null);
                  setEditingNote(false);
                  setEditingTags(false);
                }}
                aria-label="Close popover"
                className="p-1 rounded-full text-[#7B736C] hover:bg-[#F4ECE7] transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.8} />
              </button>
            </div>
          </div>

          {editingTags ? (
            <HighlightTagEditor
              compact
              tags={activePopover.highlight.tags || []}
              onChangeTags={(tags) =>
                onUpdateHighlight(activePopover.highlight.id, { tags })
              }
              onClose={() => setEditingTags(false)}
            />
          ) : editingNote ? (
            <div className="space-y-2">
              <textarea
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value.slice(0, 240))}
                rows={2}
                placeholder="Add a personal thought about this passage..."
                className="w-full px-2.5 py-2 rounded-xl border border-[#DFD5CA] bg-white text-xs text-[#34312F] focus:outline-none focus:border-[#A56572] resize-none"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingNote(false)}
                  className="text-[11px] font-medium text-[#6B645E] hover:text-[#34312F] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveNote}
                  className="px-3 py-1 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-[11px] font-medium transition-colors cursor-pointer"
                >
                  Save note
                </button>
              </div>
            </div>
          ) : (
            <>
              {(activePopover.highlight.tags?.length || 0) > 0 && (
                <div className="flex flex-wrap gap-1">
                  {activePopover.highlight.tags!.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F4E8E5] border border-[#E2C9C2] text-[10px] font-medium text-[#7D4652]"
                    >
                      <Tag className="w-2.5 h-2.5 opacity-80" aria-hidden="true" />
                      <span>{tag}</span>
                    </span>
                  ))}
                </div>
              )}
              {activePopover.highlight.note && (
                <p className="text-xs text-[#5E5751] leading-relaxed bg-[#FAF7F4] rounded-xl px-2.5 py-2">
                  {activePopover.highlight.note}
                </p>
              )}
            </>
          )}
        </div>
      )}

      {savedToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[85] inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#2E2926] text-white text-xs font-medium shadow-lg pointer-events-none"
        >
          <span
            aria-hidden="true"
            className={`w-2.5 h-2.5 rounded-full ${HIGHLIGHT_COLOR_MAP[savedToast.color].dotClass}`}
          />
          <span>
            {savedToast.bookmarked ? 'Saved & bookmarked passage' : 'Highlighted & saved passage'}
          </span>
        </div>
      )}
    </>,
    document.body
  );
}

interface SavedPassagesRailCardProps {
  articleRef: React.RefObject<HTMLElement | null>;
  articleTitle: string;
  highlights: SavedPassage[];
  onUpdateHighlight: (id: string, patch: SavedPassagePatch) => void;
  onRemoveHighlight: (id: string) => void;
  onShareHighlight?: (highlight: SavedPassage) => void;
  onClearAll: () => void;
}

export function SavedPassagesRailCard({
  articleRef,
  articleTitle,
  highlights,
  onUpdateHighlight,
  onRemoveHighlight,
  onShareHighlight,
  onClearAll,
}: SavedPassagesRailCardProps) {
  const [filterMode, setFilterMode] = useState<'all' | 'bookmarked'>('all');
  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [taggingId, setTaggingId] = useState<string | null>(null);
  const [noteInput, setNoteInput] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const bookmarkedCount = highlights.filter((h) => h.bookmarked).length;
  const visibleItems =
    filterMode === 'bookmarked' ? highlights.filter((h) => h.bookmarked) : highlights;

  const handleJumpToPassage = (hl: SavedPassage) => {
    const escapedId =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(hl.id)
        : hl.id;
    const selector = `mark[data-slp-highlight-id="${escapedId}"]`;
    const root = articleRef.current;
    const mark = root?.querySelector(selector) || document.querySelector(selector);
    if (mark instanceof HTMLElement) {
      mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const matchingMarks = document.querySelectorAll(selector);
      matchingMarks.forEach((m) => {
        m.classList.remove('slp-highlight-pulse');
        void (m as HTMLElement).offsetWidth;
        m.classList.add('slp-highlight-pulse');
      });
      return;
    }
    if (hl.sectionId) {
      document.getElementById(hl.sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleCopyOne = async (hl: SavedPassage) => {
    try {
      const formatted = hl.note ? `“${hl.text}”\nNote: ${hl.note}` : `“${hl.text}”`;
      await navigator.clipboard.writeText(formatted);
      setCopiedId(hl.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleCopyAll = async () => {
    if (visibleItems.length === 0) return;
    try {
      const lines = [
        `Saved passages from "${articleTitle}"`,
        '',
        ...visibleItems.map((hl) => {
          const prefix = hl.bookmarked ? '★ ' : '';
          const section = hl.sectionLabel ? ` (${hl.sectionLabel})` : '';
          const tagSuffix =
            hl.tags && hl.tags.length > 0 ? ` [${hl.tags.join(' · ')}]` : '';
          const noteLine = hl.note ? `\n  Note: ${hl.note}` : '';
          return `${prefix}“${hl.text}”${section}${tagSuffix}${noteLine}`;
        }),
      ];
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedAll(true);
      window.setTimeout(() => setCopiedAll(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <section
      aria-label="Saved passages and highlights"
      className="bg-white border border-[#EAE1D8] rounded-2xl p-6 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-semibold text-[#34312F] flex items-center gap-2">
            <Highlighter className="w-4 h-4 text-[#A56572]" strokeWidth={1.75} aria-hidden="true" />
            <span>Saved Passages</span>
          </h2>
          {highlights.length > 0 && (
            <p className="text-xs text-[#7B736C] mt-0.5 tabular-nums">
              {highlights.length} {highlights.length === 1 ? 'highlight' : 'highlights'}
              {bookmarkedCount > 0 ? ` · ${bookmarkedCount} bookmarked` : ''}
            </p>
          )}
        </div>
      </div>

      {highlights.length === 0 ? (
        <p className="text-xs text-[#6B645E] leading-relaxed bg-[#FAF7F4] border border-[#EFE8E1] rounded-xl p-3.5">
          Select any sentence in this article to highlight it in soft color or bookmark a favorite
          passage. Saved locally in your browser.
        </p>
      ) : (
        <>
          {bookmarkedCount > 0 && (
            <div className="flex items-center gap-1.5 text-xs">
              <button
                type="button"
                aria-pressed={filterMode === 'all'}
                onClick={() => setFilterMode('all')}
                className={`px-3 py-1 rounded-full border font-medium transition-colors cursor-pointer ${
                  filterMode === 'all'
                    ? 'bg-[#A56572] border-[#A56572] text-white'
                    : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:border-[#A56572]'
                }`}
              >
                All ({highlights.length})
              </button>
              <button
                type="button"
                aria-pressed={filterMode === 'bookmarked'}
                onClick={() => setFilterMode('bookmarked')}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-full border font-medium transition-colors cursor-pointer ${
                  filterMode === 'bookmarked'
                    ? 'bg-[#A56572] border-[#A56572] text-white'
                    : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:border-[#A56572]'
                }`}
              >
                <Bookmark className="w-3 h-3" strokeWidth={1.8} aria-hidden="true" />
                <span>Bookmarked ({bookmarkedCount})</span>
              </button>
            </div>
          )}

          <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
            {visibleItems.map((hl) => {
              const colorMeta = HIGHLIGHT_COLOR_MAP[hl.color];
              const isEditing = editingId === hl.id;
              const isTagging = taggingId === hl.id;

              return (
                <div
                  key={hl.id}
                  className={`border border-[#EFE8E1] border-l-3 ${colorMeta.accentClass} rounded-xl bg-[#FAF7F4]/70 p-3 space-y-2`}
                >
                  <button
                    type="button"
                    onClick={() => handleJumpToPassage(hl)}
                    className="block w-full text-left text-xs text-[#34312F] leading-relaxed hover:text-[#A56572] transition-colors cursor-pointer"
                    title="Jump to passage"
                  >
                    &ldquo;{hl.text}&rdquo;
                  </button>

                  {(hl.tags?.length || 0) > 0 && !isTagging && (
                    <div className="flex flex-wrap gap-1">
                      {hl.tags!.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F4E8E5] border border-[#E2C9C2] text-[10px] font-medium text-[#7D4652]"
                        >
                          <Tag className="w-2.5 h-2.5 opacity-80" aria-hidden="true" />
                          <span>{tag}</span>
                        </span>
                      ))}
                    </div>
                  )}

                  {isTagging ? (
                    <HighlightTagEditor
                      compact
                      tags={hl.tags || []}
                      onChangeTags={(tags) => onUpdateHighlight(hl.id, { tags })}
                      onClose={() => setTaggingId(null)}
                    />
                  ) : isEditing ? (
                    <div className="space-y-1.5">
                      <textarea
                        value={noteInput}
                        onChange={(e) => setNoteInput(e.target.value.slice(0, 240))}
                        rows={2}
                        placeholder="Add a quick note..."
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-xs text-[#34312F] focus:outline-none focus:border-[#A56572] resize-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="text-[11px] text-[#6B645E] hover:text-[#34312F] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateHighlight(hl.id, { note: noteInput.trim() });
                            setEditingId(null);
                          }}
                          className="px-2.5 py-0.5 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-[11px] font-medium cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : hl.note ? (
                    <p className="text-[11px] italic text-[#5E5751] leading-snug">{hl.note}</p>
                  ) : null}

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#EFE8E1]">
                    <span className="text-[10px] text-[#7B736C] truncate">
                      {hl.sectionLabel || 'Saved quote'}
                    </span>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onUpdateHighlight(hl.id, { bookmarked: !hl.bookmarked })}
                        aria-pressed={hl.bookmarked}
                        aria-label={hl.bookmarked ? 'Remove bookmark' : 'Bookmark passage'}
                        title={hl.bookmarked ? 'Remove bookmark' : 'Bookmark passage'}
                        className={`p-1 rounded-full transition-colors cursor-pointer ${
                          hl.bookmarked
                            ? 'text-[#A56572] bg-[#F4E8E5]'
                            : 'text-[#7B736C] hover:text-[#A56572] hover:bg-[#F4ECE7]'
                        }`}
                      >
                        <Bookmark
                          className={`w-3 h-3 ${hl.bookmarked ? 'fill-current' : ''}`}
                          strokeWidth={1.8}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTaggingId((prev) => (prev === hl.id ? null : hl.id));
                          setEditingId(null);
                        }}
                        aria-pressed={isTagging}
                        aria-label="Manage collection tags"
                        title="Manage collection tags"
                        className={`p-1 rounded-full transition-colors cursor-pointer ${
                          isTagging || (hl.tags?.length || 0) > 0
                            ? 'text-[#A56572] bg-[#F4E8E5]'
                            : 'text-[#7B736C] hover:text-[#A56572] hover:bg-[#F4ECE7]'
                        }`}
                      >
                        <Tag className="w-3 h-3" strokeWidth={1.8} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(hl.id);
                          setTaggingId(null);
                          setNoteInput(hl.note || '');
                        }}
                        aria-label="Edit note"
                        title="Add or edit note"
                        className="p-1 rounded-full text-[#7B736C] hover:text-[#34312F] hover:bg-[#F4ECE7] transition-colors cursor-pointer"
                      >
                        <MessageSquare className="w-3 h-3" strokeWidth={1.8} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyOne(hl)}
                        aria-label="Copy quote"
                        title="Copy quote"
                        className="p-1 rounded-full text-[#7B736C] hover:text-[#34312F] hover:bg-[#F4ECE7] transition-colors cursor-pointer"
                      >
                        {copiedId === hl.id ? (
                          <Check className="w-3 h-3 text-[#2D5F36]" strokeWidth={2} />
                        ) : (
                          <Copy className="w-3 h-3" strokeWidth={1.8} />
                        )}
                      </button>
                      {onShareHighlight && (
                        <button
                          type="button"
                          onClick={() => onShareHighlight(hl)}
                          aria-label="View citation card and share"
                          title="Citation card & share"
                          className="p-1 rounded-full text-[#A56572] hover:bg-[#F4E8E5] transition-colors cursor-pointer"
                        >
                          <Share2 className="w-3 h-3" strokeWidth={1.8} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemoveHighlight(hl.id)}
                        aria-label="Remove highlight"
                        title="Remove highlight"
                        className="p-1 rounded-full text-[#7B736C] hover:text-[#8B4D42] hover:bg-[#F9EAE8] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" strokeWidth={1.8} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-2 border-t border-[#EFE8E1] flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={handleCopyAll}
              className="inline-flex items-center gap-1.5 font-medium text-[#A56572] hover:text-[#7D4652] transition-colors cursor-pointer"
            >
              {copiedAll ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#2D5F36]" strokeWidth={2} />
                  <span>Copied notes</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.8} />
                  <span>Copy all</span>
                </>
              )}
            </button>

            {confirmClear ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                    setFilterMode('all');
                  }}
                  className="font-medium text-[#8B4D42] hover:underline cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="text-[#6B645E] hover:text-[#34312F] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="text-[#7B736C] hover:text-[#8B4D42] transition-colors cursor-pointer"
              >
                Clear all
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
