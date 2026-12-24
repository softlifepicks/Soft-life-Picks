import { useMemo, useState, type FormEvent } from 'react';
import { Plus, Tag, X } from 'lucide-react';
import {
  CURATED_HIGHLIGHT_TAGS,
  loadCustomHighlightTags,
  normalizeHighlightTag,
  registerCustomHighlightTag,
  sanitizeHighlightTags,
} from '../lib/passageHighlights';

interface HighlightTagEditorProps {
  tags: string[];
  onChangeTags: (nextTags: string[]) => void;
  onClose?: () => void;
  compact?: boolean;
}

export function HighlightTagEditor({
  tags,
  onChangeTags,
  onClose,
  compact = false,
}: HighlightTagEditorProps) {
  const [draft, setDraft] = useState('');
  const [customTags, setCustomTags] = useState<string[]>(() => loadCustomHighlightTags());

  const activeSet = useMemo(() => new Set(tags.map((t) => t.toLowerCase())), [tags]);

  const suggestionTags = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const candidate of [...customTags, ...CURATED_HIGHLIGHT_TAGS, ...tags]) {
      const key = candidate.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(candidate);
    }
    return out;
  }, [customTags, tags]);

  const handleToggle = (tag: string) => {
    const key = tag.toLowerCase();
    if (activeSet.has(key)) {
      onChangeTags(tags.filter((t) => t.toLowerCase() !== key));
    } else {
      onChangeTags(sanitizeHighlightTags([...tags, tag]));
    }
  };

  const handleAddCustom = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeHighlightTag(draft);
    if (!cleaned) return;
    const registered = registerCustomHighlightTag(cleaned) || cleaned;
    setCustomTags(loadCustomHighlightTags());
    if (!activeSet.has(registered.toLowerCase())) {
      onChangeTags(sanitizeHighlightTags([...tags, registered]));
    }
    setDraft('');
  };

  return (
    <div
      className={`rounded-xl border border-[#EAE1D6] bg-[#FAF7F4] ${
        compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider font-medium text-[#8C715B]">
          <Tag className="w-2.5 h-2.5" aria-hidden="true" />
          <span>Collection Tags ({tags.length}/6)</span>
        </span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tag editor"
            className="p-0.5 rounded-full text-[#7B736C] hover:text-[#34312F] hover:bg-[#EFE8E1] cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {suggestionTags.map((tag) => {
          const active = activeSet.has(tag.toLowerCase());
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={active}
              onClick={() => handleToggle(tag)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#A56572] border-[#A56572] text-white'
                  : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:border-[#A56572] hover:text-[#7D4652]'
              }`}
            >
              <span>{tag}</span>
              {active && <X className="w-2.5 h-2.5 opacity-85" aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      <form onSubmit={handleAddCustom} className="flex items-center gap-1.5">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value.slice(0, 24))}
          placeholder="New custom tag..."
          aria-label="Add custom highlight tag"
          className="flex-1 min-w-0 px-2.5 py-1 rounded-full border border-[#DFD5CA] bg-white text-[11px] text-[#34312F] focus:outline-none focus:border-[#A56572]"
        />
        <button
          type="submit"
          disabled={!draft.trim() || tags.length >= 6}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#34312F] hover:bg-[#4A4643] disabled:opacity-45 text-white text-[11px] font-medium transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
        >
          <Plus className="w-3 h-3" aria-hidden="true" />
          <span>Add</span>
        </button>
      </form>
    </div>
  );
}
