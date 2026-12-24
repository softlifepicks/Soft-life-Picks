export type HighlightColor = 'blush' | 'amber' | 'sage' | 'lavender';

export interface SavedPassage {
  id: string;
  articleId: string;
  articleSlug: string;
  articleTitle: string;
  text: string;
  sectionId?: string;
  sectionLabel?: string;
  color: HighlightColor;
  note?: string;
  tags?: string[];
  bookmarked: boolean;
  createdAt: number;
}

export type SavedPassagePatch = Partial<Pick<SavedPassage, 'color' | 'bookmarked' | 'note' | 'tags'>>;

export const CURATED_HIGHLIGHT_TAGS = [
  'Morning Ritual',
  'Skincare',
  'Wardrobe',
  'Home Inspo',
  'Key Takeaway',
  'Gift Idea',
] as const;

export interface HighlightColorMeta {
  id: HighlightColor;
  label: string;
  swatchClass: string;
  dotClass: string;
  accentClass: string;
  pillIdleClass: string;
  pillActiveClass: string;
}

export const HIGHLIGHT_PALETTE: HighlightColorMeta[] = [
  {
    id: 'blush',
    label: 'Soft Blush',
    swatchClass: 'bg-[#F2CBD1] border-[#D99AA4]',
    dotClass: 'bg-[#C97B88]',
    accentClass: 'border-l-[#C97B88]',
    pillIdleClass: 'bg-[#FDF4F5] border-[#EAC6CC] text-[#7D4652] hover:border-[#C97B88]',
    pillActiveClass: 'bg-[#C97B88] border-[#C97B88] text-white',
  },
  {
    id: 'amber',
    label: 'Warm Honey',
    swatchClass: 'bg-[#F7E0B5] border-[#DFB96E]',
    dotClass: 'bg-[#C99A44]',
    accentClass: 'border-l-[#C99A44]',
    pillIdleClass: 'bg-[#FEF9EE] border-[#E8D2A3] text-[#6B4F1D] hover:border-[#C99A44]',
    pillActiveClass: 'bg-[#B3832E] border-[#B3832E] text-white',
  },
  {
    id: 'sage',
    label: 'Quiet Sage',
    swatchClass: 'bg-[#CFE3D2] border-[#96BE9E]',
    dotClass: 'bg-[#6FA178]',
    accentClass: 'border-l-[#6FA178]',
    pillIdleClass: 'bg-[#F2F8F3] border-[#BDD6C1] text-[#32593A] hover:border-[#6FA178]',
    pillActiveClass: 'bg-[#56845F] border-[#56845F] text-white',
  },
  {
    id: 'lavender',
    label: 'Muted Lilac',
    swatchClass: 'bg-[#DFD4EC] border-[#B6A1CE]',
    dotClass: 'bg-[#9174B3]',
    accentClass: 'border-l-[#9174B3]',
    pillIdleClass: 'bg-[#F7F3FB] border-[#D3C4E3] text-[#533D6E] hover:border-[#9174B3]',
    pillActiveClass: 'bg-[#7A5E9C] border-[#7A5E9C] text-white',
  },
];

export const HIGHLIGHT_COLOR_MAP: Record<HighlightColor, HighlightColorMeta> = {
  blush: HIGHLIGHT_PALETTE[0],
  amber: HIGHLIGHT_PALETTE[1],
  sage: HIGHLIGHT_PALETTE[2],
  lavender: HIGHLIGHT_PALETTE[3],
};

export interface CategoryAccentMeta {
  dotClass: string;
  badgeClass: string;
  activeClass: string;
}

export function getCategoryAccentMeta(slug: string): CategoryAccentMeta {
  switch (slug) {
    case 'beauty':
      return {
        dotClass: 'bg-[#A56572]',
        badgeClass: 'bg-[#FAF2EE] border-[#E2C9C2] text-[#7D4652] hover:border-[#A56572]',
        activeClass: 'bg-[#A56572] border-[#A56572] text-white',
      };
    case 'fashion':
      return {
        dotClass: 'bg-[#C9922A]',
        badgeClass: 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D] hover:border-[#C9922A]',
        activeClass: 'bg-[#9C7222] border-[#9C7222] text-white',
      };
    case 'home-decor':
      return {
        dotClass: 'bg-[#5E8C66]',
        badgeClass: 'bg-[#F2F8F3] border-[#BDD6C1] text-[#32593A] hover:border-[#5E8C66]',
        activeClass: 'bg-[#4E7A56] border-[#4E7A56] text-white',
      };
    default:
      return {
        dotClass: 'bg-[#856BA6]',
        badgeClass: 'bg-[#F7F3FB] border-[#D3C4E3] text-[#533D6E] hover:border-[#856BA6]',
        activeClass: 'bg-[#6E568E] border-[#6E568E] text-white',
      };
  }
}

export const HIGHLIGHTS_CHANGED_EVENT = 'slp-highlights-changed';
const STORAGE_KEY = 'softlifepicks_highlights_v1';
const CUSTOM_TAGS_STORAGE_KEY = 'softlifepicks_highlight_tags_v1';
const MAX_TOTAL_HIGHLIGHTS = 300;
const MAX_PASSAGE_LEN = 600;
const MAX_NOTE_LEN = 240;
const MAX_TAG_LEN = 24;
const MAX_TAGS_PER_HIGHLIGHT = 6;
const MAX_CUSTOM_TAGS = 30;
let memoryHighlightsFallback: SavedPassage[] | null = null;
let memoryCustomTagsFallback: string[] | null = null;

export function normalizeHighlightTag(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, MAX_TAG_LEN);
}

export function sanitizeHighlightTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const tag = normalizeHighlightTag(item);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(tag);
    if (clean.length >= MAX_TAGS_PER_HIGHLIGHT) break;
  }
  return clean;
}

export function loadCustomHighlightTags(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_TAGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const tag = normalizeHighlightTag(item);
      if (!tag) continue;
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(tag);
      if (out.length >= MAX_CUSTOM_TAGS) break;
    }
    return out;
  } catch {
    return memoryCustomTagsFallback ? [...memoryCustomTagsFallback] : [];
  }
}

export function registerCustomHighlightTag(rawTag: string): string | null {
  const clean = normalizeHighlightTag(rawTag);
  if (!clean) return null;
  if (typeof window === 'undefined') return clean;
  const curatedLower = new Set(CURATED_HIGHLIGHT_TAGS.map((t) => t.toLowerCase()));
  if (curatedLower.has(clean.toLowerCase())) {
    return CURATED_HIGHLIGHT_TAGS.find((t) => t.toLowerCase() === clean.toLowerCase()) || clean;
  }
  try {
    const existing = loadCustomHighlightTags();
    const match = existing.find((t) => t.toLowerCase() === clean.toLowerCase());
    if (match) return match;
    const next = [clean, ...existing].slice(0, MAX_CUSTOM_TAGS);
    memoryCustomTagsFallback = next;
    window.localStorage.setItem(CUSTOM_TAGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    const existing = memoryCustomTagsFallback ? [...memoryCustomTagsFallback] : [];
    if (!existing.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      memoryCustomTagsFallback = [clean, ...existing].slice(0, MAX_CUSTOM_TAGS);
    }
  }
  return clean;
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `hl-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function isValidColor(raw: unknown): raw is HighlightColor {
  return raw === 'blush' || raw === 'amber' || raw === 'sage' || raw === 'lavender';
}

export function loadAllHighlights(): SavedPassage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return memoryHighlightsFallback ? [...memoryHighlightsFallback] : [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return memoryHighlightsFallback ? [...memoryHighlightsFallback] : [];
    const cleaned = parsed
      .filter(
        (item): item is SavedPassage =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.articleSlug === 'string' &&
          typeof item.text === 'string' &&
          item.text.trim().length >= 3
      )
      .map((item) => ({
        id: item.id,
        articleId: typeof item.articleId === 'string' ? item.articleId : item.articleSlug,
        articleSlug: item.articleSlug,
        articleTitle: typeof item.articleTitle === 'string' ? item.articleTitle : '',
        text: item.text.trim().slice(0, MAX_PASSAGE_LEN),
        sectionId: typeof item.sectionId === 'string' ? item.sectionId : undefined,
        sectionLabel: typeof item.sectionLabel === 'string' ? item.sectionLabel : undefined,
        color: isValidColor(item.color) ? item.color : 'blush',
        note: typeof item.note === 'string' ? item.note.slice(0, MAX_NOTE_LEN) : undefined,
        tags: sanitizeHighlightTags(item.tags),
        bookmarked: Boolean(item.bookmarked),
        createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
      }));
    memoryHighlightsFallback = cleaned;
    return cleaned;
  } catch {
    return memoryHighlightsFallback ? [...memoryHighlightsFallback] : [];
  }
}

export function saveAllHighlights(items: SavedPassage[]): void {
  if (typeof window === 'undefined') return;
  const trimmed = items.slice(0, MAX_TOTAL_HIGHLIGHTS);
  memoryHighlightsFallback = trimmed;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Keep highlights working in-memory when localStorage is blocked or full
  }
  window.dispatchEvent(new CustomEvent(HIGHLIGHTS_CHANGED_EVENT));
}

export function getHighlightsForArticle(articleId: string, articleSlug: string): SavedPassage[] {
  return loadAllHighlights()
    .filter((item) => item.articleId === articleId || item.articleSlug === articleSlug)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export interface AddHighlightInput {
  articleId: string;
  articleSlug: string;
  articleTitle: string;
  text: string;
  sectionId?: string;
  sectionLabel?: string;
  color?: HighlightColor;
  bookmarked?: boolean;
  note?: string;
  tags?: string[];
}

export function addHighlight(input: AddHighlightInput): SavedPassage[] {
  const cleanText = input.text.replace(/\s+/g, ' ').trim().slice(0, MAX_PASSAGE_LEN);
  if (cleanText.length < 3) {
    return getHighlightsForArticle(input.articleId, input.articleSlug);
  }
  const all = loadAllHighlights();
  const existingIdx = all.findIndex(
    (item) =>
      (item.articleId === input.articleId || item.articleSlug === input.articleSlug) &&
      item.text.toLowerCase() === cleanText.toLowerCase()
  );

  if (existingIdx >= 0) {
    const existing = all[existingIdx];
    all[existingIdx] = {
      ...existing,
      color: input.color || existing.color,
      bookmarked: input.bookmarked !== undefined ? input.bookmarked : existing.bookmarked,
      sectionId: input.sectionId || existing.sectionId,
      sectionLabel: input.sectionLabel || existing.sectionLabel,
      tags: input.tags ? sanitizeHighlightTags([...(existing.tags || []), ...input.tags]) : existing.tags,
    };
  } else {
    const next: SavedPassage = {
      id: generateId(),
      articleId: input.articleId,
      articleSlug: input.articleSlug,
      articleTitle: input.articleTitle,
      text: cleanText,
      sectionId: input.sectionId,
      sectionLabel: input.sectionLabel,
      color: input.color || 'blush',
      note: input.note ? input.note.trim().slice(0, MAX_NOTE_LEN) : undefined,
      tags: sanitizeHighlightTags(input.tags),
      bookmarked: Boolean(input.bookmarked),
      createdAt: Date.now(),
    };
    all.unshift(next);
  }

  saveAllHighlights(all);
  return all
    .filter((item) => item.articleId === input.articleId || item.articleSlug === input.articleSlug)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function updateHighlight(
  id: string,
  articleId: string,
  articleSlug: string,
  patch: SavedPassagePatch
): SavedPassage[] {
  const all = loadAllHighlights().map((item) => {
    if (item.id !== id) return item;
    return {
      ...item,
      ...(patch.color && isValidColor(patch.color) ? { color: patch.color } : {}),
      ...(patch.bookmarked !== undefined ? { bookmarked: patch.bookmarked } : {}),
      ...(patch.note !== undefined ? { note: patch.note.slice(0, MAX_NOTE_LEN) } : {}),
      ...(patch.tags !== undefined ? { tags: sanitizeHighlightTags(patch.tags) } : {}),
    };
  });
  saveAllHighlights(all);
  return all
    .filter((item) => item.articleId === articleId || item.articleSlug === articleSlug)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function removeHighlight(
  id: string,
  articleId: string,
  articleSlug: string
): SavedPassage[] {
  const all = loadAllHighlights().filter((item) => item.id !== id);
  saveAllHighlights(all);
  return all
    .filter((item) => item.articleId === articleId || item.articleSlug === articleSlug)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function clearArticleHighlights(articleId: string, articleSlug: string): SavedPassage[] {
  const all = loadAllHighlights().filter(
    (item) => item.articleId !== articleId && item.articleSlug !== articleSlug
  );
  saveAllHighlights(all);
  return [];
}

export const HIGHLIGHTABLE_CONTAINER_SELECTOR =
  '#overview, #design, #performance, .editorial-prose, #fit, #verdict, #faqs, [data-slp-highlightable="true"]';

export function clearInlineHighlights(root: HTMLElement | null): void {
  if (!root) return;
  const marks = root.querySelectorAll('mark[data-slp-highlight-id]');
  const touchedParents = new Set<Node>();
  marks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    touchedParents.add(parent);
    while (mark.firstChild) {
      parent.insertBefore(mark.firstChild, mark);
    }
    parent.removeChild(mark);
  });
  touchedParents.forEach((parent) => {
    parent.normalize();
  });
}

function getBlockTextSegments(block: Element): {
  segments: Array<{ node: Text; start: number; end: number }>;
  fullText: string;
} {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest('button, script, style, svg, mark[data-slp-highlight-id]')) {
        return NodeFilter.FILTER_REJECT;
      }
      if (!node.nodeValue || node.nodeValue.length === 0) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const segments: Array<{ node: Text; start: number; end: number }> = [];
  let fullText = '';
  let current = walker.nextNode();
  while (current) {
    const textNode = current as Text;
    const len = textNode.nodeValue?.length || 0;
    segments.push({ node: textNode, start: fullText.length, end: fullText.length + len });
    fullText += textNode.nodeValue || '';
    current = walker.nextNode();
  }
  return { segments, fullText };
}

function buildFlexibleWhitespaceRegex(target: string): RegExp | null {
  const trimmed = target.replace(/\s+/g, ' ').trim();
  if (trimmed.length < 3) return null;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  try {
    return new RegExp(escaped, 'i');
  } catch {
    return null;
  }
}

function wrapHighlightMatch(
  container: Element,
  regex: RegExp,
  hl: SavedPassage
): boolean {
  const { segments, fullText } = getBlockTextSegments(container);
  if (!fullText) return false;
  const match = regex.exec(fullText);
  if (!match) return false;

  const matchStart = match.index;
  const matchEnd = matchStart + match[0].length;
  const slices: Array<{ node: Text; startOffset: number; endOffset: number }> = [];

  for (const seg of segments) {
    if (seg.end <= matchStart || seg.start >= matchEnd) continue;
    const startOffset = Math.max(0, matchStart - seg.start);
    const endOffset = Math.min(seg.node.nodeValue?.length || 0, matchEnd - seg.start);
    if (endOffset > startOffset) {
      slices.push({ node: seg.node, startOffset, endOffset });
    }
  }

  if (slices.length === 0) return false;

  // Wrap in reverse document order so offsets in earlier nodes remain valid
  let wrappedAny = false;
  for (let i = slices.length - 1; i >= 0; i -= 1) {
    const { node, startOffset, endOffset } = slices[i];
    const range = document.createRange();
    range.setStart(node, startOffset);
    range.setEnd(node, endOffset);
    const mark = document.createElement('mark');
    mark.setAttribute('data-slp-highlight-id', hl.id);
    mark.setAttribute('data-slp-color', hl.color);
    if (hl.bookmarked) {
      mark.setAttribute('data-slp-bookmarked', 'true');
    }
    mark.setAttribute('tabindex', '0');
    mark.setAttribute(
      'title',
      hl.note ? `Saved note: ${hl.note}` : 'Click to edit or remove highlight'
    );
    try {
      range.surroundContents(mark);
      wrappedAny = true;
    } catch {
      // Skip malformed cross-element slices safely
    }
  }
  return wrappedAny;
}

export function getHighlightableContainers(root: HTMLElement | null): Element[] {
  const insideRoot = root ? Array.from(root.querySelectorAll(HIGHLIGHTABLE_CONTAINER_SELECTOR)) : [];
  const external =
    typeof document !== 'undefined'
      ? Array.from(document.querySelectorAll('[data-slp-highlightable="true"]'))
      : [];
  const seen = new Set<Element>();
  const combined: Element[] = [];
  for (const el of [...external, ...insideRoot]) {
    if (!seen.has(el)) {
      seen.add(el);
      combined.push(el);
    }
  }
  return combined;
}

export function clearAllPageHighlights(root: HTMLElement | null): void {
  clearInlineHighlights(root);
  if (typeof document !== 'undefined') {
    document
      .querySelectorAll('[data-slp-highlightable="true"]')
      .forEach((el) => clearInlineHighlights(el as HTMLElement));
  }
}

export function applyInlineHighlights(root: HTMLElement | null, highlights: SavedPassage[]): void {
  clearAllPageHighlights(root);
  if (highlights.length === 0) return;

  const containers = getHighlightableContainers(root);
  if (containers.length === 0) return;

  // Apply longest quotes first so shorter nested phrases don't break longer matches
  const sorted = [...highlights].sort((a, b) => b.text.length - a.text.length);

  for (const hl of sorted) {
    const regex = buildFlexibleWhitespaceRegex(hl.text);
    if (!regex) continue;

    let applied = false;
    // Pass 1: match within semantic text blocks (handles inline <strong>/<em>/<a> cleanly)
    for (const container of containers) {
      if (applied) break;
      const blocks = Array.from(
        container.querySelectorAll(
          'p, li, blockquote, td, th, figcaption, h2, h3, h4, dt, dd, [data-slp-faq-answer="true"]'
        )
      );
      const targets = blocks.length > 0 ? blocks : [container];
      for (const block of targets) {
        if (wrapHighlightMatch(block, regex, hl)) {
          applied = true;
          break;
        }
      }
    }

    // Pass 2: fallback to matching across the full container (covers leaf <div>s & multi-block selections)
    if (!applied) {
      for (const container of containers) {
        if (wrapHighlightMatch(container, regex, hl)) {
          break;
        }
      }
    }
  }
}

export function resolveNearestSectionInfo(
  node: Node | null,
  articleRoot: HTMLElement | null
): { sectionId?: string; sectionLabel?: string } {
  if (!node || !articleRoot) return {};
  const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  if (!el) return {};

  const section = el.closest('section[id]');
  if (section && articleRoot.contains(section)) {
    const heading = section.querySelector('h2, h3');
    return {
      sectionId: section.id,
      sectionLabel: heading?.textContent?.trim() || undefined,
    };
  }

  // Fallback: walk backwards inside .editorial-prose to find closest preceding h2/h3 with id
  const prose = el.closest('.editorial-prose');
  if (prose && articleRoot.contains(prose)) {
    const headings = Array.from(prose.querySelectorAll('h2[id], h3[id]'));
    for (let i = headings.length - 1; i >= 0; i -= 1) {
      const h = headings[i];
      if (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) {
        return {
          sectionId: h.id,
          sectionLabel: h.textContent?.trim() || undefined,
        };
      }
    }
  }

  return {};
}
