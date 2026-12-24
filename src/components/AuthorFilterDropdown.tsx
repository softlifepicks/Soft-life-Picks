import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Users, X } from 'lucide-react';
import type { Article, PublicAuthor } from '../types/cms';
import { EditorialImage } from './EditorialImage';

export interface AuthorFilterOption {
  key: string;
  id?: string;
  displayName: string;
  avatarUrl: string;
  roleLabel: string;
  count: number;
}

function resolveAuthorKey(
  article: Article,
  byId: Map<string, PublicAuthor>,
  byName: Map<string, PublicAuthor>
): { key: string; profile?: PublicAuthor; fallbackName: string; fallbackAvatar: string } | null {
  const cleanId = (article.authorId || '').trim();
  const cleanName = (article.authorName || '').trim();
  const cleanAvatar = (article.authorAvatar || '').trim();

  if (cleanId && byId.has(cleanId)) {
    const profile = byId.get(cleanId)!;
    return {
      key: profile.id,
      profile,
      fallbackName: profile.displayName || cleanName,
      fallbackAvatar: profile.avatarUrl || cleanAvatar,
    };
  }

  if (cleanName && byName.has(cleanName.toLowerCase())) {
    const profile = byName.get(cleanName.toLowerCase())!;
    return {
      key: profile.id,
      profile,
      fallbackName: profile.displayName || cleanName,
      fallbackAvatar: profile.avatarUrl || cleanAvatar,
    };
  }

  if (cleanId && cleanName) {
    return {
      key: cleanId,
      fallbackName: cleanName,
      fallbackAvatar: cleanAvatar,
    };
  }

  if (cleanName) {
    return {
      key: `name:${cleanName.toLowerCase()}`,
      fallbackName: cleanName,
      fallbackAvatar: cleanAvatar,
    };
  }

  return null;
}

export function buildAuthorFilterOptions(
  articles: Article[],
  publicAuthors: PublicAuthor[]
): AuthorFilterOption[] {
  const byId = new Map<string, PublicAuthor>();
  const byName = new Map<string, PublicAuthor>();
  for (const author of publicAuthors) {
    if (author.id) byId.set(author.id, author);
    if (author.displayName?.trim()) {
      byName.set(author.displayName.trim().toLowerCase(), author);
    }
  }

  const grouped = new Map<string, AuthorFilterOption>();
  for (const article of articles) {
    const resolved = resolveAuthorKey(article, byId, byName);
    if (!resolved || !resolved.fallbackName) continue;

    const existing = grouped.get(resolved.key);
    if (existing) {
      existing.count += 1;
      if (!existing.avatarUrl && resolved.fallbackAvatar) {
        existing.avatarUrl = resolved.fallbackAvatar;
      }
    } else {
      grouped.set(resolved.key, {
        key: resolved.key,
        id: resolved.profile?.id,
        displayName: resolved.profile?.displayName || resolved.fallbackName,
        avatarUrl: resolved.profile?.avatarUrl || resolved.fallbackAvatar || '',
        roleLabel: resolved.profile?.roleLabel || '',
        count: 1,
      });
    }
  }

  return Array.from(grouped.values()).sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return a.displayName.localeCompare(b.displayName);
  });
}

export function articleMatchesAuthorFilter(
  article: Article,
  selectedAuthorKey: string,
  publicAuthors: PublicAuthor[]
): boolean {
  const target = selectedAuthorKey.trim();
  if (!target || target === 'all') return true;

  const byId = new Map<string, PublicAuthor>();
  const byName = new Map<string, PublicAuthor>();
  for (const author of publicAuthors) {
    if (author.id) byId.set(author.id, author);
    if (author.displayName?.trim()) {
      byName.set(author.displayName.trim().toLowerCase(), author);
    }
  }

  const resolved = resolveAuthorKey(article, byId, byName);
  if (!resolved) return false;

  const targetLower = target.toLowerCase();
  if (resolved.key.toLowerCase() === targetLower) return true;
  if (resolved.fallbackName.toLowerCase() === targetLower) return true;
  return false;
}

interface AuthorFilterDropdownProps {
  options: AuthorFilterOption[];
  selectedAuthor: string;
  totalCount: number;
  allLabel?: string;
  ariaLabel?: string;
  onSelectAuthor: (authorKey: string) => void;
}

export function AuthorFilterDropdown({
  options,
  selectedAuthor,
  totalCount,
  allLabel = 'All Authors',
  ariaLabel = 'Filter by author',
  onSelectAuthor,
}: AuthorFilterDropdownProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const activeOption = useMemo(() => {
    if (!selectedAuthor || selectedAuthor === 'all') return null;
    const lower = selectedAuthor.trim().toLowerCase();
    return (
      options.find((opt) => opt.key.toLowerCase() === lower) ||
      options.find((opt) => opt.displayName.toLowerCase() === lower) ||
      null
    );
  }, [options, selectedAuthor]);

  if (options.length === 0) return null;

  const hasSelection = Boolean(selectedAuthor && selectedAuthor !== 'all');

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <div
        className={`inline-flex items-center rounded-full border transition-all duration-200 ${
          hasSelection
            ? 'bg-[#A56572] border-[#A56572] text-white matte-shadow-xs'
            : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#34312F] hover:border-[#C9A98F] hover:bg-[#FAF7F4]'
        }`}
      >
        <button
          type="button"
          aria-label={ariaLabel}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className={`inline-flex items-center gap-2 pl-3 py-2 text-sm whitespace-nowrap cursor-pointer ${
            hasSelection ? 'pr-1.5' : 'pr-3'
          }`}
        >
          {activeOption ? (
            <span className="w-5 h-5 rounded-full overflow-hidden border border-white/40 bg-[#F4E8E5] text-[#A56572] text-[10px] font-serif font-semibold flex items-center justify-center shrink-0">
              {activeOption.avatarUrl ? (
                <EditorialImage
                  src={activeOption.avatarUrl}
                  alt={activeOption.displayName}
                  fallbackTitle={activeOption.displayName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span>{activeOption.displayName.charAt(0).toUpperCase()}</span>
              )}
            </span>
          ) : (
            <Users className="w-3.5 h-3.5 text-[#A56572] shrink-0" aria-hidden="true" />
          )}

          <span className="max-w-[140px] truncate font-medium">
            {activeOption ? activeOption.displayName : hasSelection ? 'Author' : allLabel}
          </span>

          {!hasSelection && (
            <ChevronDown
              className={`w-4 h-4 text-[#7B736C] shrink-0 transition-transform duration-200 ${
                open ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          )}
        </button>

        {hasSelection && (
          <button
            type="button"
            aria-label="Clear author filter"
            onClick={() => {
              setOpen(false);
              onSelectAuthor('all');
            }}
            className="mr-1.5 p-1 rounded-full hover:bg-white/20 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="dropdown-panel-transition absolute left-0 sm:left-auto sm:right-0 top-full mt-2 z-30 w-64 max-h-80 overflow-y-auto bg-[#FFFDFA] border border-[#E8DDD4] rounded-2xl matte-shadow-md py-1.5"
        >
          <button
            type="button"
            role="option"
            aria-selected={!hasSelection}
            onClick={() => {
              setOpen(false);
              onSelectAuthor('all');
            }}
            className={`w-full flex items-center justify-between gap-3 text-left px-3.5 py-2.5 text-xs transition-colors cursor-pointer ${
              !hasSelection
                ? 'bg-[#F4E8E5] text-[#A56572] font-semibold'
                : 'text-[#34312F] hover:bg-[#FAF7F4]'
            }`}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <span className="w-7 h-7 rounded-full bg-[#F4ECE7] border border-[#E8DDD4] flex items-center justify-center shrink-0">
                <Users className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />
              </span>
              <span className="truncate">{allLabel}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 shrink-0">
              <span className="text-[11px] tabular-nums opacity-75">{totalCount}</span>
              {!hasSelection && <Check className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />}
            </span>
          </button>

          <div className="my-1 border-t border-[#EFE8E1]" />

          {options.map((opt) => {
            const isSelected = activeOption?.key === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  setOpen(false);
                  onSelectAuthor(opt.key);
                }}
                className={`w-full flex items-center justify-between gap-3 text-left px-3.5 py-2 text-xs transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#F4E8E5] text-[#A56572] font-semibold'
                    : 'text-[#34312F] hover:bg-[#FAF7F4]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="w-7 h-7 rounded-full overflow-hidden border border-[#E7DFD7] bg-[#F4E8E5] text-[#A56572] font-serif text-xs font-semibold flex items-center justify-center shrink-0">
                    {opt.avatarUrl ? (
                      <EditorialImage
                        src={opt.avatarUrl}
                        alt={opt.displayName}
                        fallbackTitle={opt.displayName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>{opt.displayName.charAt(0).toUpperCase()}</span>
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate leading-tight">{opt.displayName}</span>
                    {opt.roleLabel && (
                      <span
                        className={`block truncate text-[10px] leading-tight mt-0.5 ${
                          isSelected ? 'text-[#A56572]/80 font-normal' : 'text-[#7B736C] font-normal'
                        }`}
                      >
                        {opt.roleLabel}
                      </span>
                    )}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px] tabular-nums opacity-75">{opt.count}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
