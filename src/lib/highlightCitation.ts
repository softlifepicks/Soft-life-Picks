import type { HighlightColor, SavedPassage } from './passageHighlights';

export type CitationThemeId = 'paper' | 'blush' | 'sage' | 'espresso';
export type CitationAspectId = 'portrait' | 'landscape';
export type CitationStyleId = 'editorial' | 'apa' | 'mla' | 'markdown';

export interface CitationThemeSpec {
  id: CitationThemeId;
  label: string;
  bg: string;
  secondaryBg: string;
  ink: string;
  mutedInk: string;
  accent: string;
  rule: string;
  swatchHex: string;
  isDark: boolean;
}

export const CITATION_THEMES: CitationThemeSpec[] = [
  {
    id: 'paper',
    label: 'Warm Paper',
    bg: '#FCF9F4',
    secondaryBg: '#F4EDE4',
    ink: '#312D2A',
    mutedInk: '#6E665F',
    accent: '#A56572',
    rule: '#DFD5CA',
    swatchHex: '#FCF9F4',
    isDark: false,
  },
  {
    id: 'blush',
    label: 'Soft Blush',
    bg: '#F7EBEE',
    secondaryBg: '#F0DFE4',
    ink: '#382A2E',
    mutedInk: '#6E555C',
    accent: '#9A5463',
    rule: '#DFC5CB',
    swatchHex: '#F2DCE2',
    isDark: false,
  },
  {
    id: 'sage',
    label: 'Quiet Sage',
    bg: '#EFF5F0',
    secondaryBg: '#E4EDE5',
    ink: '#263429',
    mutedInk: '#546858',
    accent: '#4F7A58',
    rule: '#C7D8C9',
    swatchHex: '#DDEBE0',
    isDark: false,
  },
  {
    id: 'espresso',
    label: 'Espresso Ink',
    bg: '#1E1A18',
    secondaryBg: '#2A2421',
    ink: '#F3EDE7',
    mutedInk: '#B8ACA2',
    accent: '#DFA2B0',
    rule: '#3D3530',
    swatchHex: '#1E1A18',
    isDark: true,
  },
];

export const CITATION_THEME_MAP: Record<CitationThemeId, CitationThemeSpec> = {
  paper: CITATION_THEMES[0],
  blush: CITATION_THEMES[1],
  sage: CITATION_THEMES[2],
  espresso: CITATION_THEMES[3],
};

export function suggestCitationTheme(color: HighlightColor): CitationThemeId {
  switch (color) {
    case 'blush':
      return 'blush';
    case 'sage':
      return 'sage';
    case 'amber':
      return 'paper';
    case 'lavender':
      return 'paper';
    default:
      return 'paper';
  }
}

export interface CitationHighlightContext {
  highlight: SavedPassage;
  articleTitle: string;
  articleUrl: string;
  brandName: string;
  categoryName?: string;
  authorName?: string;
  publishedDateIso?: string;
}

export interface CitationFormatOptions {
  style: CitationStyleId;
  includeNote: boolean;
  includeTags: boolean;
  includeUrl: boolean;
}

function getSafeDate(createdAt: number, publishedDateIso?: string): Date {
  if (publishedDateIso) {
    const parsed = new Date(`${publishedDateIso.slice(0, 10)}T12:00:00Z`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  const fallback = new Date(createdAt || Date.now());
  return Number.isNaN(fallback.getTime()) ? new Date() : fallback;
}

export function formatCitationDisplayDate(createdAt: number, publishedDateIso?: string): string {
  const d = getSafeDate(createdAt, publishedDateIso);
  return d.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatMlaDate(createdAt: number, publishedDateIso?: string): string {
  const d = getSafeDate(createdAt, publishedDateIso);
  const day = d.getDate();
  const month = d.toLocaleDateString('en-US', { month: 'short' }).replace(/\.$/, '');
  const year = d.getFullYear();
  return `${day} ${month}. ${year}`;
}

function formatAuthorApa(rawAuthor: string): string {
  const trimmed = rawAuthor.trim();
  if (!trimmed) return 'SoftLifePicks Editorial Team';
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length < 2) return trimmed;
  const last = parts[parts.length - 1];
  const initials = parts
    .slice(0, -1)
    .map((p) => `${p.charAt(0).toUpperCase()}.`)
    .join(' ');
  return `${last}, ${initials}`;
}

function normalizeUrlHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'softlifepicks.com';
  }
}

export function formatHighlightCitation(
  ctx: CitationHighlightContext,
  options: CitationFormatOptions
): string {
  const quote = ctx.highlight.text.trim();
  const title = (ctx.articleTitle || ctx.highlight.articleTitle || 'Untitled Article').trim();
  const brand = (ctx.brandName || 'SoftLifePicks').trim();
  const author = (ctx.authorName || `${brand} Editorial`).trim();
  const section = ctx.highlight.sectionLabel?.trim();
  const note = options.includeNote ? ctx.highlight.note?.trim() : '';
  const tags =
    options.includeTags && ctx.highlight.tags && ctx.highlight.tags.length > 0
      ? ctx.highlight.tags
      : [];
  const url = options.includeUrl ? ctx.articleUrl.trim() : '';
  const dateObj = getSafeDate(ctx.highlight.createdAt, ctx.publishedDateIso);
  const year = dateObj.getFullYear();
  const longDate = formatCitationDisplayDate(ctx.highlight.createdAt, ctx.publishedDateIso);
  const mlaDate = formatMlaDate(ctx.highlight.createdAt, ctx.publishedDateIso);

  if (options.style === 'apa') {
    const apaAuthor = ctx.authorName ? formatAuthorApa(author) : brand;
    const sectionPart = section ? `, ${section}` : '';
    const ref = `${apaAuthor} (${year}, ${longDate}). ${title}${sectionPart}. ${brand}.${
      url ? ` ${url}` : ''
    }`;
    const extras = [
      note ? `Note: ${note}` : '',
      tags.length > 0 ? `Tags: ${tags.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    return `“${quote}”\n\n${ref}${extras ? `\n${extras}` : ''}`;
  }

  if (options.style === 'mla') {
    const sectionPart = section ? ` (${section})` : '';
    const ref = `${author}. “${title}.”${sectionPart} ${brand}, ${mlaDate}${
      url ? `, ${url}` : ''
    }.`;
    const extras = [
      note ? `Note: ${note}` : '',
      tags.length > 0 ? `Tags: ${tags.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    return `“${quote}”\n\n${ref}${extras ? `\n${extras}` : ''}`;
  }

  if (options.style === 'markdown') {
    const lines: string[] = [`> “${quote}”`];
    const sourceLabel = url ? `[${title}](${url})` : title;
    const meta = [section, brand].filter(Boolean).join(' · ');
    lines.push(`> — ${sourceLabel}${meta ? ` (${meta})` : ''}`);
    if (note) {
      lines.push('');
      lines.push(`**Note:** ${note}`);
    }
    if (tags.length > 0) {
      lines.push('');
      lines.push(`*Collections:* ${tags.join(' · ')}`);
    }
    return lines.join('\n');
  }

  // Editorial (default)
  const parts: string[] = [`“${quote}”`];
  const attribution = [author, section ? `“${title}” (${section})` : `“${title}”`, brand]
    .filter(Boolean)
    .join(' · ');
  parts.push(`— ${attribution}`);
  if (note) parts.push(`Note: ${note}`);
  if (tags.length > 0) parts.push(`Collections: ${tags.join(' · ')}`);
  if (url) parts.push(url);
  return parts.join('\n');
}

export interface SocialShareLinks {
  x: string;
  threads: string;
  linkedin: string;
  pinterest: string;
  facebook: string;
  whatsapp: string;
  email: string;
}

export function buildSocialShareLinks(
  ctx: CitationHighlightContext,
  includeNote: boolean
): SocialShareLinks {
  const quote = ctx.highlight.text.trim();
  const title = (ctx.articleTitle || ctx.highlight.articleTitle || '').trim();
  const brand = (ctx.brandName || 'SoftLifePicks').trim();
  const url = ctx.articleUrl.trim();
  const note = includeNote && ctx.highlight.note?.trim() ? `\n\n${ctx.highlight.note.trim()}` : '';

  const conciseQuote = quote.length > 210 ? `${quote.slice(0, 207).trimEnd()}…` : quote;
  const xText = `“${conciseQuote}”\n— ${title} via ${brand}`;
  const fullText = `“${quote}”${note}\n\n— ${title} (${brand})\n${url}`;
  const pinDesc = `“${conciseQuote}” — ${title} · ${brand}`;

  return {
    x: `https://twitter.com/intent/tweet?text=${encodeURIComponent(xText)}&url=${encodeURIComponent(
      url
    )}`,
    threads: `https://www.threads.net/intent/post?text=${encodeURIComponent(fullText)}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
    pinterest: `https://pinterest.com/pin/create/button/?url=${encodeURIComponent(
      url
    )}&description=${encodeURIComponent(pinDesc)}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
      url
    )}&quote=${encodeURIComponent(`“${conciseQuote}” — ${title}`)}`,
    whatsapp: `https://api.whatsapp.com/send?text=${encodeURIComponent(fullText)}`,
    email: `mailto:?subject=${encodeURIComponent(
      `Quote from ${title} — ${brand}`
    )}&body=${encodeURIComponent(fullText)}`,
  };
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        // Pack remaining words into last line with ellipsis if overflowing
        const remaining = [current, ...words.slice(i + 1)].join(' ');
        if (ctx.measureText(remaining).width <= maxWidth) {
          lines.push(remaining);
        } else {
          let clipped = remaining;
          while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
            clipped = clipped.slice(0, -1).trimEnd();
          }
          lines.push(`${clipped}…`);
        }
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

export interface RenderCitationCardOptions {
  context: CitationHighlightContext;
  themeId: CitationThemeId;
  aspect: CitationAspectId;
  includeNote: boolean;
  includeTags: boolean;
  includeUrl: boolean;
}

export async function renderCitationCardPngBlob(
  options: RenderCitationCardOptions
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;

  try {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
  } catch {
    // Continue with system fallback fonts if font loading check fails
  }

  const theme = CITATION_THEME_MAP[options.themeId];
  const isPortrait = options.aspect === 'portrait';
  const width = 1200;
  const height = isPortrait ? 1500 : 675;
  const padX = isPortrait ? 110 : 96;
  const padY = isPortrait ? 108 : 68;
  const innerWidth = width - padX * 2;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Base warm paper background
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle recessed inner frame hairline (museum archival mat effect)
  const frameInset = isPortrait ? 38 : 28;
  ctx.strokeStyle = theme.rule;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(
    frameInset,
    frameInset,
    width - frameInset * 2,
    height - frameInset * 2
  );

  // Subtle corner accent ticks
  const tick = isPortrait ? 20 : 14;
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 2.5;
  const corners: Array<[number, number, number, number]> = [
    [frameInset, frameInset, 1, 1],
    [width - frameInset, frameInset, -1, 1],
    [frameInset, height - frameInset, 1, -1],
    [width - frameInset, height - frameInset, -1, -1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * tick);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + dx * tick, cy);
    ctx.stroke();
  }

  const brand = (options.context.brandName || 'SoftLifePicks').trim();
  const title = (
    options.context.articleTitle ||
    options.context.highlight.articleTitle ||
    'Saved Passage'
  ).trim();
  const author = (options.context.authorName || '').trim();
  const category = (options.context.categoryName || '').trim();
  const section = (options.context.highlight.sectionLabel || '').trim();
  const dateLabel = formatCitationDisplayDate(
    options.context.highlight.createdAt,
    options.context.publishedDateIso
  );
  const host = normalizeUrlHost(options.context.articleUrl);

  // Top header kicker (clean unboxed metadata)
  ctx.textBaseline = 'top';
  ctx.fillStyle = theme.accent;
  ctx.font = `600 ${isPortrait ? 22 : 17}px "DM Sans", system-ui, sans-serif`;
  ctx.fillText(brand.toUpperCase(), padX, padY);

  const rightKicker = [category, dateLabel].filter(Boolean).join('  ·  ');
  ctx.textAlign = 'right';
  ctx.fillStyle = theme.mutedInk;
  ctx.font = `400 ${isPortrait ? 20 : 16}px "DM Sans", system-ui, sans-serif`;
  ctx.fillText(rightKicker, width - padX, padY + 2);
  ctx.textAlign = 'left';

  // Top hairline divider
  const topRuleY = padY + (isPortrait ? 48 : 38);
  ctx.strokeStyle = theme.rule;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, topRuleY);
  ctx.lineTo(width - padX, topRuleY);
  ctx.stroke();

  // Footer anchor zone measured from bottom
  const footerLineY = height - padY - (isPortrait ? 78 : 54);
  ctx.strokeStyle = theme.rule;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, footerLineY);
  ctx.lineTo(width - padX, footerLineY);
  ctx.stroke();

  // Footer metadata: article title, author, section, host
  const footerTextY = footerLineY + (isPortrait ? 22 : 16);
  ctx.fillStyle = theme.ink;
  ctx.font = `600 ${isPortrait ? 28 : 22}px "Cormorant Garamond", Georgia, serif`;
  const maxFooterTitleWidth = options.includeUrl ? innerWidth * 0.72 : innerWidth;
  let footerTitle = title;
  if (ctx.measureText(footerTitle).width > maxFooterTitleWidth) {
    while (
      footerTitle.length > 4 &&
      ctx.measureText(`${footerTitle}…`).width > maxFooterTitleWidth
    ) {
      footerTitle = footerTitle.slice(0, -1).trimEnd();
    }
    footerTitle = `${footerTitle}…`;
  }
  ctx.fillText(footerTitle, padX, footerTextY);

  const subMeta = [author, section].filter(Boolean).join('  ·  ');
  if (subMeta) {
    ctx.fillStyle = theme.mutedInk;
    ctx.font = `400 ${isPortrait ? 19 : 15}px "DM Sans", system-ui, sans-serif`;
    ctx.fillText(subMeta, padX, footerTextY + (isPortrait ? 36 : 27));
  }

  if (options.includeUrl) {
    ctx.textAlign = 'right';
    ctx.fillStyle = theme.accent;
    ctx.font = `500 ${isPortrait ? 20 : 16}px "DM Sans", system-ui, sans-serif`;
    ctx.fillText(host, width - padX, footerTextY + (isPortrait ? 14 : 8));
    ctx.textAlign = 'left';
  }

  // Main quote block centered vertically between top rule and footer line
  const bodyTop = topRuleY + (isPortrait ? 52 : 28);
  const bodyBottom = footerLineY - (isPortrait ? 44 : 24);
  const availHeight = bodyBottom - bodyTop;

  const rawQuote = options.context.highlight.text.trim();
  const quoteLen = rawQuote.length;
  let quoteFontSize: number;
  if (isPortrait) {
    quoteFontSize =
      quoteLen < 90 ? 64 : quoteLen < 180 ? 54 : quoteLen < 320 ? 44 : quoteLen < 450 ? 38 : 34;
  } else {
    quoteFontSize =
      quoteLen < 90 ? 48 : quoteLen < 180 ? 40 : quoteLen < 320 ? 33 : quoteLen < 450 ? 28 : 24;
  }
  const maxQuoteLines = isPortrait ? 11 : 6;
  const lineHeightRatio = 1.28;
  ctx.font = `italic 500 ${quoteFontSize}px "Cormorant Garamond", Georgia, serif`;
  const quoteLines = wrapCanvasLines(ctx, rawQuote, innerWidth, maxQuoteLines);
  const quoteBlockHeight = quoteLines.length * quoteFontSize * lineHeightRatio;

  const hasNote = Boolean(options.includeNote && options.context.highlight.note?.trim());
  const noteFontSize = isPortrait ? 23 : 17;
  let noteLines: string[] = [];
  if (hasNote) {
    ctx.font = `400 ${noteFontSize}px "DM Sans", system-ui, sans-serif`;
    noteLines = wrapCanvasLines(
      ctx,
      `Note: ${options.context.highlight.note!.trim()}`,
      innerWidth - (isPortrait ? 40 : 28),
      isPortrait ? 3 : 2
    );
  }
  const noteBlockHeight =
    noteLines.length > 0 ? noteLines.length * noteFontSize * 1.45 + (isPortrait ? 42 : 24) : 0;

  const tagsList =
    options.includeTags && options.context.highlight.tags?.length
      ? options.context.highlight.tags
      : [];
  const tagsHeight = tagsList.length > 0 ? (isPortrait ? 48 : 32) : 0;

  const openMarkHeight = isPortrait ? 64 : 38;
  const totalContentHeight = openMarkHeight + quoteBlockHeight + noteBlockHeight + tagsHeight;
  let cursorY = bodyTop + Math.max(0, (availHeight - totalContentHeight) / 2);

  // Oversized editorial opening quotation mark
  ctx.fillStyle = theme.accent;
  ctx.font = `600 ${isPortrait ? 128 : 84}px "Cormorant Garamond", Georgia, serif`;
  ctx.fillText('“', padX - 8, cursorY - (isPortrait ? 26 : 16));
  cursorY += openMarkHeight;

  // Render quote lines
  ctx.fillStyle = theme.ink;
  ctx.font = `italic 500 ${quoteFontSize}px "Cormorant Garamond", Georgia, serif`;
  for (const line of quoteLines) {
    ctx.fillText(line, padX, cursorY);
    cursorY += quoteFontSize * lineHeightRatio;
  }

  // Optional reader note band
  if (noteLines.length > 0) {
    cursorY += isPortrait ? 24 : 14;
    const noteBoxHeight = noteLines.length * noteFontSize * 1.45 + (isPortrait ? 22 : 14);
    ctx.fillStyle = theme.secondaryBg;
    ctx.fillRect(padX, cursorY, innerWidth, noteBoxHeight);
    ctx.fillStyle = theme.mutedInk;
    ctx.font = `400 ${noteFontSize}px "DM Sans", system-ui, sans-serif`;
    let ny = cursorY + (isPortrait ? 12 : 7);
    for (const nLine of noteLines) {
      ctx.fillText(nLine, padX + (isPortrait ? 20 : 14), ny);
      ny += noteFontSize * 1.45;
    }
    cursorY += noteBoxHeight;
  }

  // Optional unboxed collection tags line (typographic separator)
  if (tagsList.length > 0) {
    cursorY += isPortrait ? 24 : 14;
    ctx.fillStyle = theme.accent;
    ctx.font = `500 ${isPortrait ? 19 : 14}px "DM Sans", system-ui, sans-serif`;
    ctx.fillText(tagsList.join('   ·   '), padX, cursorY);
  }

  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export function buildCitationFilename(articleSlug: string): string {
  const safeSlug = (articleSlug || 'highlight')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `softlifepicks-quote-${safeSlug || 'passage'}.png`;
}
