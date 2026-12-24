import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Link2,
  Mail,
  Share2,
  X,
} from 'lucide-react';
import {
  CITATION_THEMES,
  CITATION_THEME_MAP,
  buildCitationFilename,
  buildSocialShareLinks,
  formatCitationDisplayDate,
  formatHighlightCitation,
  renderCitationCardPngBlob,
  suggestCitationTheme,
  type CitationAspectId,
  type CitationHighlightContext,
  type CitationStyleId,
  type CitationThemeId,
} from '../lib/highlightCitation';

interface HighlightCitationModalProps {
  context: CitationHighlightContext | null;
  onClose: () => void;
}

const CITATION_STYLES: Array<{ id: CitationStyleId; label: string }> = [
  { id: 'editorial', label: 'Editorial' },
  { id: 'apa', label: 'APA' },
  { id: 'mla', label: 'MLA' },
  { id: 'markdown', label: 'Markdown' },
];

export function HighlightCitationModal({ context, onClose }: HighlightCitationModalProps) {
  const [themeId, setThemeId] = useState<CitationThemeId>('paper');
  const [aspect, setAspect] = useState<CitationAspectId>('portrait');
  const [style, setStyle] = useState<CitationStyleId>('editorial');
  const [includeNote, setIncludeNote] = useState(true);
  const [includeTags, setIncludeTags] = useState(true);
  const [includeUrl, setIncludeUrl] = useState(true);

  const [copiedCitation, setCopiedCitation] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedImage, setCopiedImage] = useState(false);
  const [downloadedPng, setDownloadedPng] = useState(false);
  const [renderingPng, setRenderingPng] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // Sync defaults whenever a new highlight is opened
  useEffect(() => {
    if (!context) return;
    setThemeId(suggestCitationTheme(context.highlight.color));
    setIncludeNote(Boolean(context.highlight.note?.trim()));
    setIncludeTags(Boolean(context.highlight.tags && context.highlight.tags.length > 0));
    setIncludeUrl(true);
    setCopiedCitation(false);
    setCopiedLink(false);
    setCopiedImage(false);
    setDownloadedPng(false);
    setFeedbackError(null);
  }, [context]);

  // Capture Escape before underlying drawer/popover listeners, lock scroll, manage focus
  useEffect(() => {
    if (!context) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 30);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus?.();
    };
  }, [context, onClose]);

  const citationText = useMemo(() => {
    if (!context) return '';
    return formatHighlightCitation(context, {
      style,
      includeNote,
      includeTags,
      includeUrl,
    });
  }, [context, style, includeNote, includeTags, includeUrl]);

  const shareLinks = useMemo(() => {
    if (!context) return null;
    return buildSocialShareLinks(context, includeNote);
  }, [context, includeNote]);

  if (!context || typeof document === 'undefined') return null;

  const theme = CITATION_THEME_MAP[themeId];
  const hasNote = Boolean(context.highlight.note?.trim());
  const hasTags = Boolean(context.highlight.tags && context.highlight.tags.length > 0);
  const dateLabel = formatCitationDisplayDate(
    context.highlight.createdAt,
    context.publishedDateIso
  );
  const displayTitle = context.articleTitle || context.highlight.articleTitle || 'Saved Passage';
  const hostLabel = (() => {
    try {
      return new URL(context.articleUrl).hostname.replace(/^www\./, '');
    } catch {
      return 'softlifepicks.com';
    }
  })();

  const quoteLen = context.highlight.text.trim().length;
  const previewQuoteClass =
    aspect === 'portrait'
      ? quoteLen < 110
        ? 'text-2xl sm:text-[26px] leading-[1.3]'
        : quoteLen < 240
        ? 'text-xl sm:text-[22px] leading-[1.32]'
        : quoteLen < 380
        ? 'text-lg leading-[1.34]'
        : 'text-base leading-[1.36]'
      : quoteLen < 110
      ? 'text-xl sm:text-[23px] leading-[1.3]'
      : quoteLen < 240
      ? 'text-lg sm:text-xl leading-[1.32]'
      : 'text-base leading-[1.34]';

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const canCopyImage =
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function' &&
    typeof ClipboardItem !== 'undefined';

  const handleCopyCitation = async () => {
    setFeedbackError(null);
    try {
      await navigator.clipboard.writeText(citationText);
      setCopiedCitation(true);
      window.setTimeout(() => setCopiedCitation(false), 1800);
    } catch {
      setFeedbackError('Clipboard access is blocked in this browser view.');
    }
  };

  const handleCopyLink = async () => {
    setFeedbackError(null);
    try {
      await navigator.clipboard.writeText(context.articleUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setFeedbackError('Unable to copy link automatically.');
    }
  };

  const handleDownloadPng = async () => {
    setFeedbackError(null);
    setRenderingPng(true);
    try {
      const blob = await renderCitationCardPngBlob({
        context,
        themeId,
        aspect,
        includeNote,
        includeTags,
        includeUrl,
      });
      if (!blob) {
        setFeedbackError('Could not generate the citation image in this browser.');
        return;
      }
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = buildCitationFilename(context.highlight.articleSlug);
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      setDownloadedPng(true);
      window.setTimeout(() => setDownloadedPng(false), 2000);
    } catch {
      setFeedbackError('Image export failed. Please try copying the citation text instead.');
    } finally {
      setRenderingPng(false);
    }
  };

  const handleCopyImage = async () => {
    if (!canCopyImage) {
      setFeedbackError('Your browser does not support copying PNG images directly. Use Download PNG instead.');
      return;
    }
    setFeedbackError(null);
    setRenderingPng(true);
    try {
      const blob = await renderCitationCardPngBlob({
        context,
        themeId,
        aspect,
        includeNote,
        includeTags,
        includeUrl,
      });
      if (!blob) {
        setFeedbackError('Could not render image for copying.');
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopiedImage(true);
      window.setTimeout(() => setCopiedImage(false), 1800);
    } catch {
      setFeedbackError('Direct image copy is blocked here. Click Download PNG to save the card.');
    } finally {
      setRenderingPng(false);
    }
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    setFeedbackError(null);
    try {
      const blob = await renderCitationCardPngBlob({
        context,
        themeId,
        aspect,
        includeNote,
        includeTags,
        includeUrl,
      });
      if (blob && typeof File !== 'undefined') {
        const file = new File([blob], buildCitationFilename(context.highlight.articleSlug), {
          type: 'image/png',
        });
        if (
          typeof navigator.canShare === 'function' &&
          navigator.canShare({ files: [file] })
        ) {
          await navigator.share({
            title: displayTitle,
            text: citationText,
            files: [file],
          });
          return;
        }
      }
      await navigator.share({
        title: displayTitle,
        text: citationText,
        url: context.articleUrl,
      });
    } catch {
      // User dismissed share sheet or native sharing unavailable
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="citation-modal-title"
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 bg-[#231F1D]/55 backdrop-blur-[2px] modal-backdrop-transition"
      />

      {/* Modal Panel */}
      <div className="relative z-10 w-full max-w-4xl max-h-[92vh] overflow-y-auto bg-[#FCF9F4] border border-[#EAE1D6] rounded-3xl matte-shadow-md modal-panel-transition">
        {/* Top Modal Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 px-5 sm:px-7 py-4 bg-[#FCF9F4]/95 backdrop-blur-sm border-b border-[#EAE1D6]">
          <div className="min-w-0">
            <h2
              id="citation-modal-title"
              className="font-serif text-2xl font-semibold text-[#34312F] leading-tight"
            >
              Share Citation Card
            </h2>
            <p className="text-xs text-[#6B645E] mt-0.5 truncate">
              {displayTitle}
              {context.highlight.sectionLabel ? ` · ${context.highlight.sectionLabel}` : ''}
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close citation modal"
            className="p-2 rounded-full text-[#6B645E] hover:text-[#34312F] hover:bg-[#F4ECE7] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Two-Column Editorial Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.08fr_0.92fr] gap-6 sm:gap-8 p-5 sm:p-7">
          {/* Left: Live Social Citation Card Preview */}
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="inline-flex items-center gap-1 p-1 rounded-full bg-[#F4ECE7]"
                role="group"
                aria-label="Card color theme"
              >
                {CITATION_THEMES.map((item) => {
                  const active = themeId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setThemeId(item.id)}
                      title={item.label}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#FFFDFA] text-[#34312F] shadow-xs'
                          : 'text-[#6B645E] hover:text-[#34312F]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          backgroundColor: item.swatchHex,
                          borderColor: item.isDark ? '#54463F' : '#C9BBB0',
                        }}
                        className="w-2.5 h-2.5 rounded-full border shrink-0"
                      />
                      <span className="hidden sm:inline">{item.label.split(' ')[1]}</span>
                    </button>
                  );
                })}
              </div>

              <div
                className="inline-flex items-center gap-1 p-1 rounded-full bg-[#F4ECE7]"
                role="group"
                aria-label="Card aspect ratio"
              >
                {(
                  [
                    { id: 'portrait', label: '4:5 Portrait' },
                    { id: 'landscape', label: '16:9 Post' },
                  ] as Array<{ id: CitationAspectId; label: string }>
                ).map((ratio) => {
                  const active = aspect === ratio.id;
                  return (
                    <button
                      key={ratio.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setAspect(ratio.id)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#FFFDFA] text-[#34312F] shadow-xs'
                          : 'text-[#6B645E] hover:text-[#34312F]'
                      }`}
                    >
                      {ratio.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Archival Citation Card Preview Stage */}
            <div className="flex items-center justify-center rounded-2xl bg-[#EFE8E1]/70 p-4 sm:p-6 min-h-[260px]">
              <figure
                aria-label="Formatted citation card preview"
                style={{
                  backgroundColor: theme.bg,
                  color: theme.ink,
                }}
                className={`relative w-full ${
                  aspect === 'portrait'
                    ? 'max-w-[340px] aspect-[4/5] p-6 sm:p-7'
                    : 'max-w-[460px] aspect-[16/9] p-5 sm:p-6'
                } rounded-xl shadow-md flex flex-col justify-between overflow-hidden transition-all duration-200`}
              >
                {/* Recessed hairline mat border matching exported PNG */}
                <span
                  aria-hidden="true"
                  style={{ borderColor: theme.rule }}
                  className="pointer-events-none absolute inset-2.5 border rounded-[6px]"
                />
                {/* Corner accent ticks */}
                <span
                  aria-hidden="true"
                  style={{ borderColor: theme.accent }}
                  className="pointer-events-none absolute inset-2.5 border-t-2 border-l-2 w-3 h-3"
                />
                <span
                  aria-hidden="true"
                  style={{ borderColor: theme.accent }}
                  className="pointer-events-none absolute top-2.5 right-2.5 border-t-2 border-r-2 w-3 h-3"
                />
                <span
                  aria-hidden="true"
                  style={{ borderColor: theme.accent }}
                  className="pointer-events-none absolute bottom-2.5 left-2.5 border-b-2 border-l-2 w-3 h-3"
                />
                <span
                  aria-hidden="true"
                  style={{ borderColor: theme.accent }}
                  className="pointer-events-none absolute bottom-2.5 right-2.5 border-b-2 border-r-2 w-3 h-3"
                />

                {/* Top Kicker Row */}
                <div
                  style={{ borderColor: theme.rule }}
                  className="relative z-10 flex items-center justify-between gap-2 pb-2 border-b text-[9px] sm:text-[10px] tracking-[0.12em]"
                >
                  <span style={{ color: theme.accent }} className="font-semibold uppercase">
                    {context.brandName}
                  </span>
                  <span
                    style={{ color: theme.mutedInk }}
                    className="truncate text-right tracking-normal"
                  >
                    {[context.categoryName, dateLabel].filter(Boolean).join(' · ')}
                  </span>
                </div>

                {/* Quote Core */}
                <div className="relative z-10 flex-1 flex flex-col justify-center py-2.5 min-h-0">
                  <span
                    aria-hidden="true"
                    style={{ color: theme.accent }}
                    className={`font-serif font-semibold leading-none select-none ${
                      aspect === 'portrait' ? 'text-5xl -mb-2' : 'text-3xl -mb-1'
                    }`}
                  >
                    &ldquo;
                  </span>
                  <blockquote
                    style={{ color: theme.ink }}
                    className={`font-serif italic font-medium line-clamp-8 ${previewQuoteClass}`}
                  >
                    {context.highlight.text}
                  </blockquote>

                  {includeNote && hasNote && (
                    <p
                      style={{
                        backgroundColor: theme.secondaryBg,
                        color: theme.mutedInk,
                      }}
                      className={`mt-2.5 px-2.5 py-1.5 rounded text-[10px] sm:text-[11px] leading-snug ${
                        aspect === 'portrait' ? 'line-clamp-3' : 'line-clamp-2'
                      }`}
                    >
                      Note: {context.highlight.note}
                    </p>
                  )}

                  {includeTags && hasTags && (
                    <p
                      style={{ color: theme.accent }}
                      className="mt-2 text-[9px] sm:text-[10px] font-medium truncate"
                    >
                      {context.highlight.tags!.join(' · ')}
                    </p>
                  )}
                </div>

                {/* Footer Attribution Row */}
                <figcaption
                  style={{ borderColor: theme.rule }}
                  className="relative z-10 flex items-end justify-between gap-3 pt-2 border-t"
                >
                  <div className="min-w-0">
                    <p
                      style={{ color: theme.ink }}
                      className="font-serif font-semibold text-xs sm:text-sm leading-tight truncate"
                    >
                      {displayTitle}
                    </p>
                    {(context.authorName || context.highlight.sectionLabel) && (
                      <p
                        style={{ color: theme.mutedInk }}
                        className="text-[9px] sm:text-[10px] truncate mt-0.5"
                      >
                        {[context.authorName, context.highlight.sectionLabel]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                  </div>
                  {includeUrl && (
                    <span
                      style={{ color: theme.accent }}
                      className="text-[9px] sm:text-[10px] font-medium shrink-0"
                    >
                      {hostLabel}
                    </span>
                  )}
                </figcaption>
              </figure>
            </div>

            {/* Image Export Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadPng}
                disabled={renderingPng}
                className="flex-1 min-w-[150px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-[#A56572] hover:bg-[#925562] disabled:opacity-60 text-white text-xs font-medium transition-colors cursor-pointer"
              >
                {downloadedPng ? (
                  <>
                    <Check className="w-3.5 h-3.5" strokeWidth={2.2} />
                    <span>Downloaded PNG</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" strokeWidth={1.9} />
                    <span>{renderingPng ? 'Rendering…' : 'Download PNG Card'}</span>
                  </>
                )}
              </button>

              {canCopyImage && (
                <button
                  type="button"
                  onClick={handleCopyImage}
                  disabled={renderingPng}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-[#FFFDFA] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-[#34312F] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copiedImage ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#2D5F36]" strokeWidth={2.2} />
                      <span>Image copied</span>
                    </>
                  ) : (
                    <>
                      <ImageIcon className="w-3.5 h-3.5" strokeWidth={1.8} />
                      <span>Copy image</span>
                    </>
                  )}
                </button>
              )}

              {canNativeShare && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  aria-label="Share using device menu"
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5" strokeWidth={1.8} />
                  <span>Share</span>
                </button>
              )}
            </div>

            {feedbackError && (
              <p
                role="alert"
                className="text-[11px] text-[#8B4D42] bg-[#FDF2F2] border border-[#F1D5D5] rounded-xl px-3 py-2"
              >
                {feedbackError}
              </p>
            )}
          </div>

          {/* Right: Citation Format, Customization Toggles & Social Links */}
          <div className="flex flex-col gap-5">
            {/* Include Toggles */}
            <div className="space-y-2">
              <p className="text-[11px] uppercase tracking-wider font-medium text-[#8C715B]">
                Card Details
              </p>
              <div className="flex flex-wrap gap-2">
                {hasNote && (
                  <button
                    type="button"
                    aria-pressed={includeNote}
                    onClick={() => setIncludeNote((v) => !v)}
                    className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                      includeNote
                        ? 'bg-[#34312F] border-[#34312F] text-white'
                        : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:border-[#C9A98F]'
                    }`}
                  >
                    Personal note
                  </button>
                )}
                {hasTags && (
                  <button
                    type="button"
                    aria-pressed={includeTags}
                    onClick={() => setIncludeTags((v) => !v)}
                    className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                      includeTags
                        ? 'bg-[#34312F] border-[#34312F] text-white'
                        : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:border-[#C9A98F]'
                    }`}
                  >
                    Collection tags
                  </button>
                )}
                <button
                  type="button"
                  aria-pressed={includeUrl}
                  onClick={() => setIncludeUrl((v) => !v)}
                  className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                    includeUrl
                      ? 'bg-[#34312F] border-[#34312F] text-white'
                      : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:border-[#C9A98F]'
                  }`}
                >
                  Source link
                </button>
              </div>
            </div>

            {/* Formatted Citation Switcher & Copy Box */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] uppercase tracking-wider font-medium text-[#8C715B]">
                  Formatted Citation
                </p>
                <div
                  className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-[#F4ECE7]"
                  role="group"
                  aria-label="Citation format style"
                >
                  {CITATION_STYLES.map((item) => {
                    const active = style === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setStyle(item.id)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#FFFDFA] text-[#34312F] shadow-xs'
                            : 'text-[#6B645E] hover:text-[#34312F]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <pre className="whitespace-pre-wrap break-words font-sans text-xs text-[#34312F] leading-relaxed bg-[#FAF7F4] border border-[#EAE1D6] rounded-2xl p-3.5 max-h-40 overflow-y-auto">
                {citationText}
              </pre>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyCitation}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium transition-colors cursor-pointer"
                >
                  {copiedCitation ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#9EE2A8]" strokeWidth={2.2} />
                      <span>Citation copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" strokeWidth={1.8} />
                      <span>Copy citation</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#FFFDFA] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-[#34312F] text-xs font-medium transition-colors cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#2D5F36]" strokeWidth={2.2} />
                      <span>Link copied</span>
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5" strokeWidth={1.8} />
                      <span>Copy passage link</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Social Sharing Intents */}
            {shareLinks && (
              <div className="space-y-2.5 pt-2 border-t border-[#EAE1D6]">
                <p className="text-[11px] uppercase tracking-wider font-medium text-[#8C715B]">
                  Share Directly To
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[
                    { label: 'X / Twitter', href: shareLinks.x },
                    { label: 'Threads', href: shareLinks.threads },
                    { label: 'Pinterest', href: shareLinks.pinterest },
                    { label: 'LinkedIn', href: shareLinks.linkedin },
                    { label: 'Facebook', href: shareLinks.facebook },
                    { label: 'WhatsApp', href: shareLinks.whatsapp },
                  ].map((net) => (
                    <a
                      key={net.label}
                      href={net.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center px-3 py-2 rounded-full bg-[#FFFDFA] border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-xs font-medium text-[#34312F] transition-colors whitespace-nowrap"
                    >
                      {net.label}
                    </a>
                  ))}
                  <a
                    href={shareLinks.email}
                    className="col-span-2 sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full bg-[#F4E8E5] border border-[#E2C9C2] hover:border-[#A56572] text-xs font-medium text-[#7D4652] transition-colors whitespace-nowrap"
                  >
                    <Mail className="w-3.5 h-3.5" strokeWidth={1.8} aria-hidden="true" />
                    <span>Send via Email</span>
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
