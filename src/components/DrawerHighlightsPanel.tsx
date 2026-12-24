import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bookmark,
  Check,
  Copy,
  Highlighter,
  MessageSquare,
  Share2,
  Tag,
  Trash2,
} from 'lucide-react';
import {
  HIGHLIGHT_COLOR_MAP,
  HIGHLIGHT_PALETTE,
  getCategoryAccentMeta,
  type HighlightColor,
  type SavedPassage,
  type SavedPassagePatch,
} from '../lib/passageHighlights';
import { HighlightTagEditor } from './HighlightTagEditor';

export interface ResolvedDrawerHighlight extends SavedPassage {
  categorySlug: string;
  categoryName: string;
  href: string;
}

interface DrawerHighlightsPanelProps {
  highlights: ResolvedDrawerHighlight[];
  totalCount: number;
  searchQuery?: string;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  onUpdateHighlight: (
    id: string,
    articleId: string,
    articleSlug: string,
    patch: SavedPassagePatch
  ) => void;
  onRemoveHighlight: (id: string, articleId: string, articleSlug: string) => void;
  onClearAllHighlights: () => void;
  onTagClick?: (tag: string) => void;
  onShareHighlight?: (highlight: ResolvedDrawerHighlight) => void;
  onCloseDrawer: () => void;
  formatTimeAgo: (timestamp: number) => string;
}

function renderHighlightedText(text: string, query?: string): ReactNode {
  const terms = (query || '')
    .trim()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  if (terms.length === 0 || !text) return text;

  const uniqueTerms = Array.from(new Set(terms))
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (uniqueTerms.length === 0) return text;

  const regex = new RegExp(`(${uniqueTerms.join('|')})`, 'gi');
  const lowerSet = new Set(terms.map((t) => t.toLowerCase()));
  const parts = text.split(regex);
  if (parts.length <= 1) return text;

  return parts.map((part, idx) =>
    lowerSet.has(part.toLowerCase()) ? (
      <mark
        key={idx}
        className="bg-[#F6DDE1] text-[#34312F] rounded-[3px] px-0.5 font-medium"
      >
        {part}
      </mark>
    ) : (
      part
    )
  );
}

export function DrawerHighlightsPanel({
  highlights,
  totalCount,
  searchQuery,
  hasActiveFilters,
  onResetFilters,
  onUpdateHighlight,
  onRemoveHighlight,
  onClearAllHighlights,
  onTagClick,
  onShareHighlight,
  onCloseDrawer,
  formatTimeAgo,
}: DrawerHighlightsPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [taggingId, setTaggingId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const handleCopyOne = async (hl: ResolvedDrawerHighlight) => {
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const header = hl.articleTitle ? `${hl.articleTitle}\n` : '';
      const noteLine = hl.note ? `\nNote: ${hl.note}` : '';
      await navigator.clipboard.writeText(
        `${header}“${hl.text}”${noteLine}\n${origin}${hl.href}`
      );
      setCopiedId(hl.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleCopyAll = async () => {
    if (highlights.length === 0) return;
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const text = highlights
        .map((hl) => {
          const star = hl.bookmarked ? '★ ' : '';
          const meta = [hl.categoryName, hl.sectionLabel].filter(Boolean).join(' · ');
          const tagSuffix =
            hl.tags && hl.tags.length > 0 ? ` [${hl.tags.join(' · ')}]` : '';
          const noteLine = hl.note ? `\n  Note: ${hl.note}` : '';
          return `${star}“${hl.text}”\n  — ${hl.articleTitle}${
            meta ? ` (${meta})` : ''
          }${tagSuffix}${noteLine}\n  ${origin}${hl.href}`;
        })
        .join('\n\n');
      await navigator.clipboard.writeText(text);
      setCopiedAll(true);
      window.setTimeout(() => setCopiedAll(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  if (totalCount === 0) {
    return (
      <div className="flex flex-col items-center justify-center text-center py-8 px-4">
        <div className="w-14 h-14 rounded-full bg-[#F4E8E5] text-[#A56572] flex items-center justify-center mb-4">
          <Highlighter className="w-6 h-6" strokeWidth={1.65} aria-hidden="true" />
        </div>
        <h3 className="font-serif text-2xl font-semibold text-[#34312F] mb-2">
          No saved highlights yet
        </h3>
        <p className="text-sm text-[#5E5751] leading-relaxed max-w-xs mb-6">
          Open any review or blog story and select text to highlight passages in soft blush, honey,
          sage, or lilac. They will collect right here for easy filtering.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <Link
            to="/reviews"
            onClick={onCloseDrawer}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium rounded-full transition-colors"
          >
            <span>Browse Reviews</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
          <Link
            to="/blog"
            onClick={onCloseDrawer}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#FFFDFA] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-[#34312F] text-xs font-medium rounded-full transition-colors"
          >
            <span>Explore Blog</span>
          </Link>
        </div>
      </div>
    );
  }

  if (highlights.length === 0) {
    return (
      <div className="text-center py-12 px-4 bg-[#F8F4F0] border border-[#E7DFD7] rounded-2xl">
        <p className="font-serif text-xl font-semibold text-[#34312F] mb-1.5">
          No matching highlights
        </p>
        <p className="text-xs text-[#5E5751] mb-4">
          Try selecting another highlight color, category, or clearing your search filter.
        </p>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="px-4 py-2 bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium rounded-full transition-colors cursor-pointer"
          >
            Show All Highlights
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ul className="space-y-3">
        {highlights.map((hl, idx) => {
          const colorMeta = HIGHLIGHT_COLOR_MAP[hl.color];
          const categoryMeta = getCategoryAccentMeta(hl.categorySlug);
          const isEditing = editingId === hl.id;
          const isTagging = taggingId === hl.id;
          const itemDelay = `${Math.min(idx, 6) * 35}ms`;

          return (
            <li
              key={hl.id}
              style={{ '--item-delay': itemDelay } as CSSProperties}
              className={`drawer-item-enter matte-card border-l-3 ${colorMeta.accentClass} rounded-2xl p-3.5 space-y-2.5`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-medium ${categoryMeta.badgeClass}`}
                >
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full ${categoryMeta.dotClass}`}
                  />
                  <span>{hl.categoryName}</span>
                </span>
                <span className="text-[10px] text-[#8A8078] tabular-nums">
                  {formatTimeAgo(hl.createdAt)}
                </span>
              </div>

              <Link
                to={hl.href}
                onClick={onCloseDrawer}
                className="block text-xs text-[#34312F] leading-relaxed hover:text-[#A56572] transition-colors"
                title="Open article at this passage"
              >
                &ldquo;{renderHighlightedText(hl.text, searchQuery)}&rdquo;
              </Link>

              <p className="text-[11px] text-[#6B645E] truncate">
                <Link
                  to={hl.href}
                  onClick={onCloseDrawer}
                  className="font-medium hover:text-[#A56572] underline underline-offset-2"
                >
                  {renderHighlightedText(hl.articleTitle || 'View article', searchQuery)}
                </Link>
                {hl.sectionLabel ? (
                  <>
                    {' · '}
                    {renderHighlightedText(hl.sectionLabel, searchQuery)}
                  </>
                ) : null}
              </p>

              {(hl.tags?.length || 0) > 0 && !isTagging && (
                <div className="flex flex-wrap gap-1.5">
                  {hl.tags!.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onTagClick?.(tag)}
                      title={`Filter highlights by "${tag}"`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F4E8E5] border border-[#E2C9C2] hover:border-[#A56572] text-[10px] font-medium text-[#7D4652] transition-colors cursor-pointer"
                    >
                      <Tag className="w-2.5 h-2.5 opacity-80" aria-hidden="true" />
                      <span>{renderHighlightedText(tag, searchQuery)}</span>
                    </button>
                  ))}
                </div>
              )}

              {isTagging ? (
                <HighlightTagEditor
                  compact
                  tags={hl.tags || []}
                  onChangeTags={(tags) =>
                    onUpdateHighlight(hl.id, hl.articleId, hl.articleSlug, { tags })
                  }
                  onClose={() => setTaggingId(null)}
                />
              ) : isEditing ? (
                <div className="space-y-1.5">
                  <textarea
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value.slice(0, 240))}
                    rows={2}
                    placeholder="Add a personal thought about this passage..."
                    className="w-full px-2.5 py-1.5 rounded-xl border border-[#DFD5CA] bg-white text-xs text-[#34312F] focus:outline-none focus:border-[#A56572] resize-none"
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
                        onUpdateHighlight(hl.id, hl.articleId, hl.articleSlug, {
                          note: noteDraft.trim(),
                        });
                        setEditingId(null);
                      }}
                      className="px-3 py-1 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-[11px] font-medium cursor-pointer"
                    >
                      Save note
                    </button>
                  </div>
                </div>
              ) : hl.note ? (
                <p className="text-[11px] italic text-[#5E5751] leading-snug bg-[#FAF7F4] rounded-xl px-2.5 py-2">
                  {renderHighlightedText(hl.note, searchQuery)}
                </p>
              ) : null}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#EFE8E1]">
                {/* Quick Highlight Color Switcher */}
                <div
                  className="flex items-center gap-1"
                  role="group"
                  aria-label="Change highlight color"
                >
                  {HIGHLIGHT_PALETTE.map((swatch) => {
                    const active = hl.color === swatch.id;
                    return (
                      <button
                        key={swatch.id}
                        type="button"
                        onClick={() =>
                          onUpdateHighlight(hl.id, hl.articleId, hl.articleSlug, {
                            color: swatch.id as HighlightColor,
                          })
                        }
                        title={`Switch to ${swatch.label}`}
                        aria-label={`Switch highlight color to ${swatch.label}`}
                        aria-pressed={active}
                        className={`w-3.5 h-3.5 rounded-full border transition-transform hover:scale-115 cursor-pointer ${
                          swatch.swatchClass
                        } ${active ? 'ring-1.5 ring-offset-1 ring-[#34312F]' : ''}`}
                      />
                    );
                  })}
                </div>

                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateHighlight(hl.id, hl.articleId, hl.articleSlug, {
                        bookmarked: !hl.bookmarked,
                      })
                    }
                    aria-pressed={hl.bookmarked}
                    aria-label={hl.bookmarked ? 'Remove bookmark' : 'Bookmark highlight'}
                    title={hl.bookmarked ? 'Remove bookmark' : 'Bookmark highlight'}
                    className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                      hl.bookmarked
                        ? 'text-[#A56572] bg-[#F4E8E5]'
                        : 'text-[#7B736C] hover:text-[#A56572] hover:bg-[#F4ECE7]'
                    }`}
                  >
                    <Bookmark
                      className={`w-3.5 h-3.5 ${hl.bookmarked ? 'fill-current' : ''}`}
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
                    className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                      isTagging || (hl.tags?.length || 0) > 0
                        ? 'text-[#A56572] bg-[#F4E8E5]'
                        : 'text-[#7B736C] hover:text-[#A56572] hover:bg-[#F4ECE7]'
                    }`}
                  >
                    <Tag className="w-3.5 h-3.5" strokeWidth={1.8} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(hl.id);
                      setTaggingId(null);
                      setNoteDraft(hl.note || '');
                    }}
                    aria-label="Add or edit note"
                    title="Add or edit note"
                    className="p-1.5 rounded-full text-[#7B736C] hover:text-[#34312F] hover:bg-[#F4ECE7] transition-colors cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.8} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyOne(hl)}
                    aria-label="Copy quote"
                    title="Copy quote"
                    className="p-1.5 rounded-full text-[#7B736C] hover:text-[#34312F] hover:bg-[#F4ECE7] transition-colors cursor-pointer"
                  >
                    {copiedId === hl.id ? (
                      <Check className="w-3.5 h-3.5 text-[#2D5F36]" strokeWidth={2} />
                    ) : (
                      <Copy className="w-3.5 h-3.5" strokeWidth={1.8} />
                    )}
                  </button>
                  {onShareHighlight && (
                    <button
                      type="button"
                      onClick={() => onShareHighlight(hl)}
                      aria-label="View citation card and share"
                      title="Citation card & share"
                      className="p-1.5 rounded-full text-[#A56572] hover:bg-[#F4E8E5] transition-colors cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" strokeWidth={1.8} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveHighlight(hl.id, hl.articleId, hl.articleSlug)}
                    aria-label="Remove highlight"
                    title="Remove highlight"
                    className="p-1.5 rounded-full text-[#7B736C] hover:text-[#8B4D42] hover:bg-[#F9EAE8] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.8} />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="pt-2 border-t border-[#EAE1D6] flex items-center justify-between gap-2 text-xs">
        <button
          type="button"
          onClick={handleCopyAll}
          className="inline-flex items-center gap-1.5 font-medium text-[#A56572] hover:text-[#7D4652] transition-colors cursor-pointer"
        >
          {copiedAll ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#2D5F36]" strokeWidth={2} />
              <span>Copied highlights</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" strokeWidth={1.8} />
              <span>Copy {hasActiveFilters ? 'filtered' : 'all'} notes</span>
            </>
          )}
        </button>

        {confirmClear ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClearAllHighlights();
                setConfirmClear(false);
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
    </div>
  );
}
