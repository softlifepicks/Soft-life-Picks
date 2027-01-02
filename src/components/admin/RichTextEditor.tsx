import React, { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Camera,
  Code2,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Quote,
  Redo2,
  ShoppingBag,
  Table,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { makeId, saveMediaItem } from '../../lib/cmsService';
import { buildResponsiveImageAttrs } from '../../lib/responsiveImages';
import {
  IMAGE_FILE_INPUT_ACCEPT,
  inferImageMimeType,
  validateImageFileForUpload,
} from '../../lib/imageFormats';
import { uploadImageFile } from '../../lib/mediaUpload';
import { sanitizeEditorialHtml } from '../../lib/sanitizeHtml';
import { isSafeHttpUrl } from '../../lib/seo';
import type { MediaItem } from '../../types/cms';
import { UnsplashImagePickerModal } from './UnsplashImagePickerModal';

export interface RichTextEditorHandle {
  insertLink: (url: string, label: string, relMode?: LinkRelMode) => 'selection' | 'cursor' | 'appended';
}

interface RichTextEditorProps {
  value: string;
  onChange: (next: string) => void;
  mediaItems: MediaItem[];
  onMediaUploaded?: () => Promise<void>;
  editorHandleRef?: React.MutableRefObject<RichTextEditorHandle | null>;
}

type ActivePanel = null | 'link' | 'image' | 'affiliate' | 'table';
type LinkRelMode = 'dofollow' | 'nofollow' | 'sponsored';

function detectLinkRelMode(anchor: HTMLAnchorElement | null): LinkRelMode {
  if (!anchor) return 'nofollow';
  const rel = (anchor.getAttribute('rel') || '').toLowerCase().split(/\s+/);
  if (rel.includes('sponsored')) return 'sponsored';
  if (rel.includes('nofollow')) return 'nofollow';
  return 'dofollow';
}

function buildRelAttr(mode: LinkRelMode, isExternal: boolean): string {
  const tokens: string[] = [];
  if (isExternal) tokens.push('noopener', 'noreferrer');
  if (mode === 'sponsored') tokens.push('sponsored', 'nofollow');
  else if (mode === 'nofollow') tokens.push('nofollow');
  return tokens.join(' ');
}

interface ToolbarState {
  block: string;
  bold: boolean;
  italic: boolean;
  ul: boolean;
  ol: boolean;
  inTable: boolean;
  activeLinkHref: string | null;
  activeLinkRelMode: LinkRelMode;
}

export function RichTextEditor({
  value,
  onChange,
  mediaItems,
  onMediaUploaded,
  editorHandleRef,
}: RichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const lastEmittedRef = useRef<string | null>(null);

  const [sourceMode, setSourceMode] = useState(false);
  const [activePanel, setActivePanel] = useState<ActivePanel>(null);
  const [toolbarState, setToolbarState] = useState<ToolbarState>({
    block: 'p',
    bold: false,
    italic: false,
    ul: false,
    ol: false,
    inTable: false,
    activeLinkHref: null,
    activeLinkRelMode: 'nofollow',
  });

  // Link popover state
  const [linkUrl, setLinkUrl] = useState('https://');
  const [linkText, setLinkText] = useState('');
  const [linkRelMode, setLinkRelMode] = useState<LinkRelMode>('nofollow');
  const [editingExistingLink, setEditingExistingLink] = useState(false);

  // Image popover state
  const [imageUrl, setImageUrl] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [imageCaption, setImageCaption] = useState('');
  const [imageLinkUrl, setImageLinkUrl] = useState('');
  const [imageLinkRelMode, setImageLinkRelMode] = useState<LinkRelMode>('nofollow');
  const [editingExistingImage, setEditingExistingImage] = useState(false);
  const selectedImageRef = useRef<HTMLImageElement | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [unsplashOpen, setUnsplashOpen] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);

  // Affiliate button popover state
  const [affiliateUrl, setAffiliateUrl] = useState('https://www.amazon.com/dp/?tag=softlifepicks-20');
  const [affiliateLabel, setAffiliateLabel] = useState('Check Price on Amazon');
  const [affiliateRelMode, setAffiliateRelMode] = useState<LinkRelMode>('sponsored');

  // Table builder popover state
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(2);
  const [tableHeaderRow, setTableHeaderRow] = useState(true);

  useEffect(() => {
    if (sourceMode) return;
    const el = editorRef.current;
    if (!el) return;
    if (lastEmittedRef.current !== null && (value === lastEmittedRef.current || document.activeElement === el)) {
      return;
    }
    const incoming = sanitizeEditorialHtml(value || '<p></p>');
    if (lastEmittedRef.current === null || incoming !== lastEmittedRef.current) {
      el.innerHTML = incoming || '<p><br></p>';
      lastEmittedRef.current = incoming;
    }
  }, [value, sourceMode]);

  const getCellFromNode = (node: Node | null): HTMLTableCellElement | null => {
    const root = editorRef.current;
    if (!root || !node) return null;
    let cur: Node | null = node.nodeType === Node.TEXT_NODE ? node.parentNode : node;
    while (cur && cur !== root) {
      if (cur instanceof HTMLTableCellElement) return cur;
      cur = cur.parentNode;
    }
    return null;
  };

  const getActiveTableCell = (): HTMLTableCellElement | null => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const cell = getCellFromNode(sel.anchorNode);
      if (cell) return cell;
    }
    if (savedRangeRef.current) {
      return getCellFromNode(savedRangeRef.current.startContainer);
    }
    return null;
  };

  const getLinkFromNode = (node: Node | null): HTMLAnchorElement | null => {
    const root = editorRef.current;
    if (!root || !node) return null;
    let cur: Node | null = node.nodeType === Node.TEXT_NODE ? node.parentNode : node;
    while (cur && cur !== root) {
      if (cur instanceof HTMLAnchorElement) return cur;
      cur = cur.parentNode;
    }
    return null;
  };

  const getActiveLinkElement = (): HTMLAnchorElement | null => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const anchor = getLinkFromNode(sel.anchorNode);
      if (anchor) return anchor;
    }
    if (savedRangeRef.current) {
      return getLinkFromNode(savedRangeRef.current.startContainer);
    }
    return null;
  };

  const updateToolbarState = () => {
    if (sourceMode || !editorRef.current) return;
    try {
      const blockRaw = (document.queryCommandValue('formatBlock') || 'p')
        .toLowerCase()
        .replace(/[<>]/g, '');
      const sel = window.getSelection();
      const inTable = Boolean(
        sel && sel.rangeCount > 0 && getCellFromNode(sel.anchorNode)
      );
      const activeAnchor =
        sel && sel.rangeCount > 0 ? getLinkFromNode(sel.anchorNode) : null;
      setToolbarState({
        block: blockRaw || 'p',
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        ul: document.queryCommandState('insertUnorderedList'),
        ol: document.queryCommandState('insertOrderedList'),
        inTable,
        activeLinkHref: activeAnchor ? activeAnchor.getAttribute('href') : null,
        activeLinkRelMode: detectLinkRelMode(activeAnchor),
      });
    } catch {
      // Ignore queryCommand errors in unsupported browsers
    }
  };

  const saveSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      if (editorRef.current && editorRef.current.contains(range.commonAncestorContainer)) {
        savedRangeRef.current = range.cloneRange();
      }
    }
    updateToolbarState();
  };

  const restoreSelection = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    try {
      document.execCommand('defaultParagraphSeparator', false, 'p');
    } catch {
      // Ignore
    }
    const sel = window.getSelection();
    if (!sel) return;
    if (
      savedRangeRef.current &&
      el.contains(savedRangeRef.current.commonAncestorContainer)
    ) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    } else {
      const fallbackRange = document.createRange();
      fallbackRange.selectNodeContents(el);
      fallbackRange.collapse(false);
      sel.removeAllRanges();
      sel.addRange(fallbackRange);
      savedRangeRef.current = fallbackRange.cloneRange();
    }
  };

  const syncHtmlFromDom = () => {
    const el = editorRef.current;
    if (!el) return;
    const clean = sanitizeEditorialHtml(el.innerHTML);
    lastEmittedRef.current = clean;
    onChange(clean);
    updateToolbarState();
  };

  const execCommand = (command: string, val?: string) => {
    if (sourceMode) return;
    restoreSelection();
    document.execCommand(command, false, val);
    saveSelection();
    syncHtmlFromDom();
  };

  const insertHtmlAtCursor = (html: string) => {
    if (sourceMode) {
      const next = `${value || ''}\n${html}`;
      lastEmittedRef.current = next;
      onChange(next);
      return;
    }
    restoreSelection();
    const ok = document.execCommand('insertHTML', false, html);
    if (!ok && editorRef.current) {
      editorRef.current.insertAdjacentHTML('beforeend', html);
    }
    saveSelection();
    syncHtmlFromDom();
  };

  useEffect(() => {
    if (!editorHandleRef) return;
    const escapeHtml = (str: string) =>
      str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    editorHandleRef.current = {
      insertLink: (rawUrl: string, rawLabel: string, relMode: LinkRelMode = 'dofollow') => {
        const trimmedUrl = (rawUrl || '').trim();
        const isExternal = /^https?:\/\//i.test(trimmedUrl);
        const safeUrl = escapeHtml(trimmedUrl);
        const safeFallback = escapeHtml((rawLabel || trimmedUrl).trim());
        const rel = buildRelAttr(relMode, isExternal);
        const relAttr = rel ? ` rel="${rel}"` : '';
        const targetAttr = isExternal ? ' target="_blank"' : '';

        if (sourceMode) {
          const snippet = `<p>Related: <a href="${safeUrl}"${relAttr}${targetAttr}>${safeFallback}</a></p>`;
          const next = `${value || ''}\n${snippet}`;
          lastEmittedRef.current = next;
          onChange(next);
          return 'appended';
        }

        const el = editorRef.current;
        if (!el) return 'appended';

        const hadSavedRange = Boolean(
          savedRangeRef.current && el.contains(savedRangeRef.current.commonAncestorContainer)
        );
        const activeSel = window.getSelection();
        const hadLiveRange = Boolean(
          activeSel && activeSel.rangeCount > 0 && el.contains(activeSel.getRangeAt(0).commonAncestorContainer)
        );

        if (!hadSavedRange && !hadLiveRange) {
          const snippet = `<p>Related: <a href="${safeUrl}"${relAttr}${targetAttr}>${safeFallback}</a></p>`;
          el.insertAdjacentHTML('beforeend', snippet);
          syncHtmlFromDom();
          el.focus();
          return 'appended';
        }

        restoreSelection();
        const sel = window.getSelection();
        const selectedText =
          sel && sel.rangeCount > 0 && el.contains(sel.anchorNode) ? sel.toString().trim() : '';

        if (selectedText) {
          const html = `<a href="${safeUrl}"${relAttr}${targetAttr}>${escapeHtml(selectedText)}</a>`;
          const ok = document.execCommand('insertHTML', false, html);
          if (!ok) {
            el.insertAdjacentHTML('beforeend', `<p>${html}</p>`);
          }
          saveSelection();
          syncHtmlFromDom();
          return 'selection';
        }

        const html = `<a href="${safeUrl}"${relAttr}${targetAttr}>${safeFallback}</a> `;
        const ok = document.execCommand('insertHTML', false, html);
        if (!ok) {
          el.insertAdjacentHTML('beforeend', `<p>Related: ${html}</p>`);
        }
        saveSelection();
        syncHtmlFromDom();
        return 'cursor';
      },
    };

    return () => {
      editorHandleRef.current = null;
    };
  });

  const openPanel = (panel: ActivePanel, forceOpen = false) => {
    saveSelection();
    setPanelError(null);
    if (panel === 'link') {
      const existingAnchor = !sourceMode ? getActiveLinkElement() : null;
      if (existingAnchor) {
        setEditingExistingLink(true);
        setLinkText(existingAnchor.textContent || '');
        setLinkUrl(existingAnchor.getAttribute('href') || 'https://');
        setLinkRelMode(detectLinkRelMode(existingAnchor));
      } else {
        setEditingExistingLink(false);
        const sel = window.getSelection();
        const selectedText =
          sel &&
          editorRef.current &&
          sel.rangeCount > 0 &&
          editorRef.current.contains(sel.anchorNode)
            ? sel.toString()
            : '';
        setLinkText(selectedText);
        setLinkUrl('https://');
        setLinkRelMode('dofollow');
      }
    } else if (panel === 'image' && !forceOpen) {
      selectedImageRef.current = null;
      setEditingExistingImage(false);
      setImageUrl('');
      setImageAlt('');
      setImageCaption('');
      setImageLinkUrl('');
      setImageLinkRelMode('nofollow');
    }
    setActivePanel((prev) => (forceOpen ? panel : prev === panel ? null : panel));
  };

  const applyAnchorAttributes = (anchor: HTMLAnchorElement, url: string, mode: LinkRelMode) => {
    const isExternal = /^https?:\/\//i.test(url);
    anchor.setAttribute('href', url);
    if (isExternal) {
      anchor.setAttribute('target', '_blank');
    } else {
      anchor.removeAttribute('target');
    }
    const relVal = buildRelAttr(mode, isExternal);
    if (relVal) {
      anchor.setAttribute('rel', relVal);
    } else {
      anchor.removeAttribute('rel');
    }
  };

  const applyLink = () => {
    const raw = linkUrl.trim();
    const normalized = /^www\./i.test(raw) ? `https://${raw}` : raw;
    if (!isSafeHttpUrl(normalized)) {
      setPanelError('Enter a valid http(s) or relative URL.');
      return;
    }
    const isExternal = /^https?:\/\//i.test(normalized);
    const relVal = buildRelAttr(linkRelMode, isExternal);
    const attrs = `${isExternal ? ' target="_blank"' : ''}${relVal ? ` rel="${relVal}"` : ''}`;

    const existingAnchor = !sourceMode && editingExistingLink ? getActiveLinkElement() : null;
    if (existingAnchor) {
      applyAnchorAttributes(existingAnchor, normalized, linkRelMode);
      if (linkText.trim()) {
        existingAnchor.textContent = linkText.trim();
      }
      syncHtmlFromDom();
      setEditingExistingLink(false);
      setActivePanel(null);
      return;
    }

    if (linkText.trim()) {
      const safeText = linkText
        .trim()
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      insertHtmlAtCursor(`<a href="${normalized}"${attrs}>${safeText}</a>`);
    } else {
      restoreSelection();
      const sel = window.getSelection();
      if (sel && sel.toString().trim()) {
        const safeSelected = sel
          .toString()
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
        insertHtmlAtCursor(`<a href="${normalized}"${attrs}>${safeSelected}</a>`);
      } else {
        insertHtmlAtCursor(`<a href="${normalized}"${attrs}>${normalized}</a>`);
      }
    }
    setEditingExistingLink(false);
    setActivePanel(null);
  };

  const handleActiveLinkRelChange = (mode: LinkRelMode) => {
    if (sourceMode) return;
    const anchor = getActiveLinkElement();
    if (!anchor) return;
    const href = anchor.getAttribute('href') || '';
    applyAnchorAttributes(anchor, href, mode);
    syncHtmlFromDom();
  };

  const handleUnlink = () => {
    if (sourceMode) return;
    const anchor = getActiveLinkElement();
    if (!anchor || !anchor.parentNode) return;
    const frag = document.createDocumentFragment();
    while (anchor.firstChild) {
      frag.appendChild(anchor.firstChild);
    }
    anchor.replaceWith(frag);
    if (activePanel === 'link') setActivePanel(null);
    setEditingExistingLink(false);
    syncHtmlFromDom();
  };

  const resetImagePanel = () => {
    selectedImageRef.current = null;
    setEditingExistingImage(false);
    setImageUrl('');
    setImageAlt('');
    setImageCaption('');
    setImageLinkUrl('');
    setImageLinkRelMode('nofollow');
    setPanelError(null);
    setActivePanel(null);
  };

  const applyImage = (srcVal?: string, altVal?: string, captionVal?: string) => {
    const raw = (srcVal ?? imageUrl).trim();
    const url = /^www\./i.test(raw) ? `https://${raw}` : raw;
    if (!isSafeHttpUrl(url)) {
      setPanelError('Enter a valid image URL or upload an image file.');
      return;
    }

    const rawLink = imageLinkUrl.trim();
    const normalizedLink = /^www\./i.test(rawLink) ? `https://${rawLink}` : rawLink;
    const hasLink = normalizedLink.length > 0;
    if (hasLink && !normalizedLink.startsWith('#') && !isSafeHttpUrl(normalizedLink)) {
      setPanelError('Enter a valid link URL (https://..., /path, or #anchor), or leave it blank.');
      return;
    }

    const safeAlt = (altVal ?? imageAlt ?? 'Editorial photo')
      .trim()
      .replace(/"/g, '&quot;');
    const cleanCaptionText = (captionVal ?? imageCaption ?? '').trim();
    const cleanCaptionHtml = cleanCaptionText
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const responsive = buildResponsiveImageAttrs(url, '(max-width: 768px) 100vw, 760px');

    // Update an existing image clicked inside the editor in place
    if (
      !sourceMode &&
      editingExistingImage &&
      selectedImageRef.current &&
      editorRef.current?.contains(selectedImageRef.current)
    ) {
      const imgEl = selectedImageRef.current;
      imgEl.setAttribute('src', responsive.src);
      if (responsive.srcSet) imgEl.setAttribute('srcset', responsive.srcSet);
      else imgEl.removeAttribute('srcset');
      if (responsive.sizes) imgEl.setAttribute('sizes', responsive.sizes);
      else imgEl.removeAttribute('sizes');
      imgEl.setAttribute('alt', (altVal ?? imageAlt ?? 'Editorial photo').trim());

      const parentAnchor =
        imgEl.parentElement?.tagName === 'A' ? (imgEl.parentElement as HTMLAnchorElement) : null;
      if (hasLink) {
        if (parentAnchor) {
          applyAnchorAttributes(parentAnchor, normalizedLink, imageLinkRelMode);
        } else {
          const anchor = document.createElement('a');
          applyAnchorAttributes(anchor, normalizedLink, imageLinkRelMode);
          imgEl.replaceWith(anchor);
          anchor.appendChild(imgEl);
        }
      } else if (parentAnchor) {
        parentAnchor.replaceWith(imgEl);
      }

      const fig = imgEl.closest('figure');
      if (fig) {
        const existingCap = fig.querySelector('figcaption');
        if (cleanCaptionText) {
          if (existingCap) {
            existingCap.textContent = cleanCaptionText;
          } else {
            const cap = document.createElement('figcaption');
            cap.textContent = cleanCaptionText;
            fig.appendChild(cap);
          }
        } else if (existingCap) {
          existingCap.remove();
        }
      }

      syncHtmlFromDom();
      resetImagePanel();
      return;
    }

    const srcAttr = responsive.src.replace(/"/g, '&quot;');
    const srcSetAttr = responsive.srcSet
      ? ` srcset="${responsive.srcSet.replace(/"/g, '&quot;')}"`
      : '';
    const sizesAttr = responsive.sizes
      ? ` sizes="${responsive.sizes.replace(/"/g, '&quot;')}"`
      : '';
    const imgMarkup = `<img src="${srcAttr}"${srcSetAttr}${sizesAttr} alt="${safeAlt}" loading="lazy" decoding="async" />`;

    let wrappedImgMarkup = imgMarkup;
    if (hasLink) {
      const isExternal = /^https?:\/\//i.test(normalizedLink);
      const safeHref = normalizedLink.replace(/"/g, '&quot;');
      const relVal = buildRelAttr(imageLinkRelMode, isExternal);
      const targetAttr = isExternal ? ' target="_blank"' : '';
      const relAttr = relVal ? ` rel="${relVal}"` : '';
      wrappedImgMarkup = `<a href="${safeHref}"${targetAttr}${relAttr}>${imgMarkup}</a>`;
    }

    if (cleanCaptionHtml) {
      insertHtmlAtCursor(
        `<figure>${wrappedImgMarkup}<figcaption>${cleanCaptionHtml}</figcaption></figure><p><br></p>`
      );
    } else {
      insertHtmlAtCursor(`<p>${wrappedImgMarkup}</p><p><br></p>`);
    }
    resetImagePanel();
  };

  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (sourceMode) return;
    const target = e.target as HTMLElement | null;
    if (target && target.tagName === 'IMG' && editorRef.current?.contains(target)) {
      const imgEl = target as HTMLImageElement;
      const parentAnchor =
        imgEl.parentElement?.tagName === 'A' ? (imgEl.parentElement as HTMLAnchorElement) : null;
      if (parentAnchor) {
        e.preventDefault();
      }
      const fig = imgEl.closest('figure');
      const cap = fig?.querySelector('figcaption');
      selectedImageRef.current = imgEl;
      setEditingExistingImage(true);
      setImageUrl(imgEl.getAttribute('src') || '');
      setImageAlt(imgEl.getAttribute('alt') || '');
      setImageCaption((cap?.textContent || '').trim());
      setImageLinkUrl(parentAnchor?.getAttribute('href') || '');
      setImageLinkRelMode(parentAnchor ? detectLinkRelMode(parentAnchor) : 'nofollow');
      setPanelError(null);
      setActivePanel('image');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!auth.currentUser) {
      setPanelError('Please sign in again before uploading an image.');
      e.target.value = '';
      return;
    }
    const validationError = validateImageFileForUpload(file);
    if (validationError) {
      setPanelError(validationError);
      e.target.value = '';
      return;
    }
    setPanelError(null);
    setUploadingImage(true);
    try {
      const result = await uploadImageFile(file);
      const fallbackAlt = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
      await saveMediaItem(
        {
          id: makeId('media'),
          filename: result.filename || file.name,
          url: result.url,
          altText: imageAlt.trim() || fallbackAlt,
          mimeType: result.mimeType || inferImageMimeType(result.filename || file.name, file.type),
          sizeBytes: result.sizeBytes || file.size,
          uploadedBy: auth.currentUser.uid,
        },
        true
      );
      if (onMediaUploaded) {
        await onMediaUploaded();
      }
      applyImage(result.url, imageAlt.trim() || fallbackAlt);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Unable to upload image.');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const applyAffiliateButton = () => {
    const raw = affiliateUrl.trim();
    const url = /^www\./i.test(raw) ? `https://${raw}` : raw;
    if (!isSafeHttpUrl(url)) {
      setPanelError('Enter a valid Amazon or affiliate URL.');
      return;
    }
    const safeLabel = (affiliateLabel.trim() || 'Check Price on Amazon')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const isExternal = /^https?:\/\//i.test(url);
    const relVal = buildRelAttr(affiliateRelMode, isExternal);
    const attrs = `${isExternal ? ' target="_blank"' : ''}${relVal ? ` rel="${relVal}"` : ''}`;
    insertHtmlAtCursor(
      `<p><a href="${url}" class="affiliate-btn"${attrs}><strong>${safeLabel}</strong></a></p><p><br></p>`
    );
    setActivePanel(null);
  };

  const placeCursorInCell = (cell: HTMLTableCellElement) => {
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(cell);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    savedRangeRef.current = range.cloneRange();
    editorRef.current?.focus();
  };

  const applyInsertTable = (rows = tableRows, cols = tableCols, withHeader = tableHeaderRow) => {
    const safeRows = Math.max(1, Math.min(15, Math.round(rows)));
    const safeCols = Math.max(1, Math.min(8, Math.round(cols)));
    const headerHtml = withHeader
      ? `<thead><tr>${Array.from({ length: safeCols }, (_, i) =>
          `<th>${i === 0 ? 'Specification' : i === 1 ? 'Details' : `Column ${i + 1}`}</th>`
        ).join('')}</tr></thead>`
      : '';
    const bodyRowCount = withHeader ? Math.max(1, safeRows - 1) : safeRows;
    const bodyRowsHtml = Array.from({ length: bodyRowCount }, (_, rIdx) =>
      `<tr>${Array.from({ length: safeCols }, (_, cIdx) =>
        `<td>${rIdx === 0 && cIdx === 0 ? 'Item' : 'Details'}</td>`
      ).join('')}</tr>`
    ).join('');
    insertHtmlAtCursor(`<table>${headerHtml}<tbody>${bodyRowsHtml}</tbody></table><p><br></p>`);
    setActivePanel(null);
  };

  const handleTableAction = (
    action: 'addRowAbove' | 'addRowBelow' | 'deleteRow' | 'addColLeft' | 'addColRight' | 'deleteCol' | 'deleteTable'
  ) => {
    if (sourceMode) return;
    const cell = getActiveTableCell();
    if (!cell) return;
    const row = cell.parentElement as HTMLTableRowElement | null;
    const table = cell.closest('table');
    if (!row || !table) return;

    const colIndex = cell.cellIndex;

    if (action === 'deleteTable') {
      const nextEl = table.nextElementSibling;
      table.remove();
      if (nextEl && editorRef.current?.contains(nextEl)) {
        const range = document.createRange();
        range.setStart(nextEl, 0);
        range.collapse(true);
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
          savedRangeRef.current = range.cloneRange();
        }
      }
      syncHtmlFromDom();
      return;
    }

    if (action === 'addRowAbove' || action === 'addRowBelow') {
      const section = row.parentElement;
      const inThead = section?.tagName === 'THEAD';
      const colCount = Math.max(1, row.cells.length);
      const newRow = document.createElement('tr');
      const cellTag = inThead && action === 'addRowAbove' ? 'th' : 'td';
      for (let i = 0; i < colCount; i += 1) {
        const nextCell = document.createElement(cellTag);
        nextCell.innerHTML = i === 0 ? 'Row' : 'Details';
        newRow.appendChild(nextCell);
      }
      if (inThead && action === 'addRowBelow') {
        let tbody = table.querySelector('tbody');
        if (!tbody) {
          tbody = document.createElement('tbody');
          table.appendChild(tbody);
        }
        tbody.insertBefore(newRow, tbody.firstChild);
      } else {
        section?.insertBefore(newRow, action === 'addRowAbove' ? row : row.nextSibling);
      }
      const focusTarget = newRow.cells[Math.min(colIndex, newRow.cells.length - 1)];
      if (focusTarget) placeCursorInCell(focusTarget);
      syncHtmlFromDom();
      return;
    }

    if (action === 'deleteRow') {
      const allRows = Array.from(table.querySelectorAll('tr'));
      if (allRows.length <= 1) {
        table.remove();
        syncHtmlFromDom();
        return;
      }
      const rowPos = allRows.indexOf(row);
      const fallbackRow = allRows[rowPos + 1] || allRows[rowPos - 1];
      const section = row.parentElement;
      row.remove();
      if (section && section.children.length === 0 && (section.tagName === 'THEAD' || section.tagName === 'TBODY')) {
        section.remove();
      }
      if (fallbackRow) {
        const target = fallbackRow.cells[Math.min(colIndex, fallbackRow.cells.length - 1)];
        if (target) placeCursorInCell(target);
      }
      syncHtmlFromDom();
      return;
    }

    if (action === 'addColLeft' || action === 'addColRight') {
      const allRows = Array.from(table.querySelectorAll('tr'));
      let focusTarget: HTMLTableCellElement | null = null;
      allRows.forEach((tr) => {
        const isHeader = tr.parentElement?.tagName === 'THEAD' || tr.cells[0]?.tagName === 'TH';
        const newCell = document.createElement(isHeader ? 'th' : 'td');
        newCell.innerHTML = isHeader ? 'Column' : 'Details';
        const refIdx = action === 'addColLeft' ? colIndex : colIndex + 1;
        const refCell = tr.cells[refIdx] || null;
        tr.insertBefore(newCell, refCell);
        if (tr === row) focusTarget = newCell;
      });
      if (focusTarget) placeCursorInCell(focusTarget);
      syncHtmlFromDom();
      return;
    }

    if (action === 'deleteCol') {
      const allRows = Array.from(table.querySelectorAll('tr'));
      const maxCols = Math.max(...allRows.map((tr) => tr.cells.length));
      if (maxCols <= 1) {
        table.remove();
        syncHtmlFromDom();
        return;
      }
      allRows.forEach((tr) => {
        if (tr.cells[colIndex]) tr.cells[colIndex].remove();
      });
      const fallback = row.cells[Math.min(colIndex, row.cells.length - 1)];
      if (fallback) placeCursorInCell(fallback);
      syncHtmlFromDom();
    }
  };

  const handlePaste = () => {
    setTimeout(() => {
      const el = editorRef.current;
      if (!el) return;
      const cleaned = sanitizeEditorialHtml(el.innerHTML);
      if (cleaned !== el.innerHTML) {
        el.innerHTML = cleaned || '<p><br></p>';
      }
      lastEmittedRef.current = cleaned;
      onChange(cleaned);
    }, 0);
  };

  return (
    <div className="border border-[#E5DBD1] rounded-3xl bg-white shadow-2xs">
      {/* Sticky Toolbar & Inline Popovers */}
      <div className="sticky top-[var(--admin-sticky-top,64px)] z-20 rounded-t-3xl bg-[#FAF6F2] border-b border-[#EFE8E1] shadow-2xs [overflow-anchor:none]">
        <div className="px-4 py-2.5 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('formatBlock', '<h2>')}
          disabled={sourceMode}
          title="Heading 2"
          className={`px-2 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40 cursor-pointer ${
            !sourceMode && toolbarState.block === 'h2'
              ? 'bg-white text-[#A56572] shadow-2xs'
              : 'hover:bg-white text-[#34312F]'
          }`}
        >
          H2
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('formatBlock', '<h3>')}
          disabled={sourceMode}
          title="Heading 3"
          className={`px-2 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40 cursor-pointer ${
            !sourceMode && toolbarState.block === 'h3'
              ? 'bg-white text-[#A56572] shadow-2xs'
              : 'hover:bg-white text-[#34312F]'
          }`}
        >
          H3
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('formatBlock', '<p>')}
          disabled={sourceMode}
          title="Paragraph"
          className={`px-2 py-1.5 rounded-lg text-xs font-medium disabled:opacity-40 cursor-pointer ${
            !sourceMode && toolbarState.block === 'p'
              ? 'bg-white text-[#A56572] shadow-2xs'
              : 'hover:bg-white text-[#5E5751]'
          }`}
        >
          P
        </button>

        <span className="h-4 w-px bg-[#E6DCD4] mx-1" aria-hidden="true" />

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('bold')}
          disabled={sourceMode}
          title="Bold"
          className={`p-1.5 rounded-lg disabled:opacity-40 cursor-pointer ${
            !sourceMode && toolbarState.bold
              ? 'bg-white text-[#A56572] shadow-2xs'
              : 'hover:bg-white text-[#34312F]'
          }`}
        >
          <Bold className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('italic')}
          disabled={sourceMode}
          title="Italic"
          className={`p-1.5 rounded-lg disabled:opacity-40 cursor-pointer ${
            !sourceMode && toolbarState.italic
              ? 'bg-white text-[#A56572] shadow-2xs'
              : 'hover:bg-white text-[#34312F]'
          }`}
        >
          <Italic className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('insertUnorderedList')}
          disabled={sourceMode}
          title="Bulleted list"
          className={`p-1.5 rounded-lg disabled:opacity-40 cursor-pointer ${
            !sourceMode && toolbarState.ul
              ? 'bg-white text-[#A56572] shadow-2xs'
              : 'hover:bg-white text-[#34312F]'
          }`}
        >
          <List className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('insertOrderedList')}
          disabled={sourceMode}
          title="Numbered list"
          className={`p-1.5 rounded-lg disabled:opacity-40 cursor-pointer ${
            !sourceMode && toolbarState.ol
              ? 'bg-white text-[#A56572] shadow-2xs'
              : 'hover:bg-white text-[#34312F]'
          }`}
        >
          <ListOrdered className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() =>
            execCommand(
              'formatBlock',
              toolbarState.block === 'blockquote' ? '<p>' : '<blockquote>'
            )
          }
          disabled={sourceMode}
          title="Quotation"
          className={`p-1.5 rounded-lg disabled:opacity-40 cursor-pointer ${
            !sourceMode && toolbarState.block === 'blockquote'
              ? 'bg-white text-[#A56572] shadow-2xs'
              : 'hover:bg-white text-[#34312F]'
          }`}
        >
          <Quote className="w-4 h-4" />
        </button>

        <span className="h-4 w-px bg-[#E6DCD4] mx-1" aria-hidden="true" />

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => openPanel('link')}
          title={toolbarState.activeLinkHref ? 'Edit link' : 'Insert link'}
          className={`p-1.5 rounded-lg cursor-pointer ${
            activePanel === 'link' || (!sourceMode && toolbarState.activeLinkHref)
              ? 'bg-white text-[#A56572] shadow-2xs'
              : 'hover:bg-white text-[#34312F]'
          }`}
        >
          <Link2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => openPanel('image')}
          title="Insert image"
          className={`p-1.5 rounded-lg cursor-pointer ${
            activePanel === 'image' ? 'bg-white text-[#A56572]' : 'hover:bg-white text-[#34312F]'
          }`}
        >
          <ImageIcon className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            saveSelection();
            setUnsplashOpen(true);
          }}
          title="Search & insert Unsplash photos"
          aria-label="Search Unsplash"
          className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
            unsplashOpen
              ? 'bg-white text-[#A56572] shadow-2xs'
              : 'hover:bg-white text-[#34312F]'
          }`}
        >
          <Camera className="w-4 h-4 text-[#A56572]" />
          <span className="hidden sm:inline">Unsplash</span>
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => openPanel('table')}
          title="Insert or configure table"
          className={`p-1.5 rounded-lg cursor-pointer ${
            activePanel === 'table' || (!sourceMode && toolbarState.inTable)
              ? 'bg-white text-[#A56572] shadow-2xs'
              : 'hover:bg-white text-[#34312F]'
          }`}
        >
          <Table className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => openPanel('affiliate')}
          title="Insert Amazon affiliate button"
          className={`p-1.5 rounded-lg cursor-pointer ${
            activePanel === 'affiliate' ? 'bg-white text-[#A56572]' : 'hover:bg-white text-[#34312F]'
          }`}
        >
          <ShoppingBag className="w-4 h-4" />
        </button>

        <span className="h-4 w-px bg-[#E6DCD4] mx-1" aria-hidden="true" />

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('undo')}
          disabled={sourceMode}
          title="Undo"
          className="p-1.5 rounded-lg hover:bg-white text-[#5E5751] disabled:opacity-40 cursor-pointer"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand('redo')}
          disabled={sourceMode}
          title="Redo"
          className="p-1.5 rounded-lg hover:bg-white text-[#5E5751] disabled:opacity-40 cursor-pointer"
        >
          <Redo2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => {
            if (!sourceMode) {
              syncHtmlFromDom();
            } else {
              lastEmittedRef.current = null;
            }
            setSourceMode((v) => !v);
          }}
          title={sourceMode ? 'Switch to Visual Editor' : 'View / Edit HTML'}
          className={`ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
            sourceMode
              ? 'bg-[#A56572] text-white'
              : 'bg-white border border-[#E6DCD4] text-[#5E5751] hover:text-[#34312F]'
          }`}
        >
          <Code2 className="w-3.5 h-3.5" />
          <span>{sourceMode ? 'Visual' : 'HTML'}</span>
        </button>
        </div>

        {/* Inline Insert Popovers */}
        {activePanel === 'link' && (
          <div className="bg-[#FAF7F4] border-t border-[#EFE8E1] px-4 py-3.5 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={linkText}
                onChange={(e) => setLinkText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyLink();
                  }
                }}
                placeholder="Link text (optional)"
                className="px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-full text-xs w-44 focus:outline-none focus:border-[#A56572]"
              />
              <input
                type="url"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyLink();
                  }
                }}
                placeholder="https://..."
                className="px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-full text-xs flex-1 min-w-[200px] focus:outline-none focus:border-[#A56572]"
              />
              <button
                type="button"
                onClick={applyLink}
                className="px-4 py-2 rounded-full bg-[#A56572] text-white text-xs font-medium hover:bg-[#925562] transition-colors cursor-pointer"
              >
                {editingExistingLink ? 'Update Link' : 'Insert Link'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActivePanel(null);
                  setEditingExistingLink(false);
                }}
                aria-label="Close link bar"
                className="p-1.5 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Dedicated Dofollow / Nofollow Toggle Switch */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-[#EAE0D6]">
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-2.5">
                  <span
                    className={`text-xs font-medium transition-colors ${
                      linkRelMode === 'nofollow' || linkRelMode === 'sponsored'
                        ? 'text-[#34312F]'
                        : 'text-[#8C8178]'
                    }`}
                  >
                    Nofollow
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={linkRelMode === 'dofollow'}
                    aria-label="Toggle between Nofollow and Dofollow link attribute"
                    onClick={() =>
                      setLinkRelMode((prev) => (prev === 'dofollow' ? 'nofollow' : 'dofollow'))
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A56572] ${
                      linkRelMode === 'dofollow' ? 'bg-[#A56572]' : 'bg-[#CFC2B6]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-2xs transition-transform ${
                        linkRelMode === 'dofollow' ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                  <span
                    className={`text-xs font-medium transition-colors ${
                      linkRelMode === 'dofollow' ? 'text-[#A56572]' : 'text-[#8C8178]'
                    }`}
                  >
                    Dofollow
                  </span>
                </div>

                <label className="inline-flex items-center gap-1.5 pl-3 border-l border-[#DFD5CA] text-xs text-[#5E5751] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={linkRelMode === 'sponsored'}
                    onChange={(e) =>
                      setLinkRelMode(e.target.checked ? 'sponsored' : 'nofollow')
                    }
                    className="rounded border-[#D4C7BA] text-[#A56572] focus:ring-[#A56572]"
                  />
                  <span>Mark as sponsored</span>
                </label>
              </div>

              <p className="text-[11px] text-[#7B736C] font-mono">
                {linkRelMode === 'dofollow'
                  ? 'SEO: Passes link value (no nofollow)'
                  : linkRelMode === 'sponsored'
                  ? 'rel="sponsored nofollow"'
                  : 'rel="nofollow"'}
              </p>
            </div>

            {panelError && <p className="w-full text-xs text-red-700">{panelError}</p>}
          </div>
        )}

        {activePanel === 'image' && (
          <div className="bg-[#FAF7F4] border-t border-[#EFE8E1] px-4 py-3 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#DFD5CA] hover:border-[#A56572] text-xs font-medium text-[#34312F] cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#A56572]" />
                <span>{uploadingImage ? 'Uploading...' : 'Upload Photo'}</span>
                <input
                  type="file"
                  accept={IMAGE_FILE_INPUT_ACCEPT}
                  onChange={handleFileUpload}
                  disabled={uploadingImage}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  saveSelection();
                  setUnsplashOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#F4E8E5] border border-[#E5C9C1] hover:border-[#A56572] text-xs font-medium text-[#A56572] cursor-pointer transition-colors"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Search Unsplash</span>
              </button>
              <input
                type="text"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyImage();
                  }
                }}
                placeholder="Or paste image URL (/uploads/... or https://...)"
                className="px-3.5 py-1.5 bg-white border border-[#DFD5CA] rounded-full text-xs flex-1 min-w-[180px]"
              />
              <input
                type="text"
                value={imageAlt}
                onChange={(e) => setImageAlt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyImage();
                  }
                }}
                placeholder="Alt text"
                className="px-3.5 py-1.5 bg-white border border-[#DFD5CA] rounded-full text-xs w-36"
              />
              <input
                type="text"
                value={imageCaption}
                onChange={(e) => setImageCaption(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyImage();
                  }
                }}
                placeholder="Caption (optional)"
                className="px-3.5 py-1.5 bg-white border border-[#DFD5CA] rounded-full text-xs w-40"
              />
              <button
                type="button"
                onClick={() => applyImage()}
                className="px-4 py-1.5 rounded-full bg-[#A56572] text-white text-xs font-medium hover:bg-[#925562] cursor-pointer"
              >
                {editingExistingImage ? 'Update' : 'Insert'}
              </button>
              <button
                type="button"
                onClick={resetImagePanel}
                aria-label="Close image bar"
                className="p-1 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Optional Clickable Image Link */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#EFE8E1]">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#5E5751] shrink-0">
                <Link2 className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />
                <span>Clickable link (optional)</span>
              </span>
              <input
                type="text"
                value={imageLinkUrl}
                onChange={(e) => {
                  setImageLinkUrl(e.target.value);
                  if (panelError) setPanelError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyImage();
                  }
                }}
                placeholder="https://... or /reviews/... (leave blank for non-clickable)"
                aria-label="Optional image link URL"
                className="px-3.5 py-1.5 bg-white border border-[#DFD5CA] rounded-full text-xs flex-1 min-w-[210px] focus:outline-none focus:border-[#A56572]"
              />
              {imageLinkUrl.trim() && (
                <>
                  <div
                    role="group"
                    aria-label="Image link SEO attribute"
                    className="inline-flex items-center rounded-full bg-white border border-[#DFD5CA] p-0.5 text-[11px]"
                  >
                    {(
                      [
                        { id: 'dofollow', label: 'Dofollow' },
                        { id: 'nofollow', label: 'Nofollow' },
                        { id: 'sponsored', label: 'Sponsored' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={imageLinkRelMode === opt.id}
                        onClick={() => setImageLinkRelMode(opt.id)}
                        className={`px-2.5 py-1 rounded-full font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          imageLinkRelMode === opt.id
                            ? 'bg-[#A56572] text-white'
                            : 'text-[#5E5751] hover:text-[#34312F]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setImageLinkUrl('')}
                    className="px-2.5 py-1 rounded-full bg-white border border-[#EED2D2] hover:bg-[#FDF2F2] text-[11px] font-medium text-[#B84A4A] cursor-pointer whitespace-nowrap"
                  >
                    Remove Link
                  </button>
                </>
              )}
            </div>
            {mediaItems.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                <span className="text-[11px] text-[#7B736C] shrink-0">Library:</span>
                {mediaItems.slice(0, 10).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => applyImage(m.url, imageAlt.trim() || m.altText)}
                    title={`Insert ${m.filename}`}
                    className="w-10 h-10 rounded-lg overflow-hidden border border-[#DFD5CA] hover:border-[#A56572] shrink-0 bg-white cursor-pointer"
                  >
                    {(() => {
                      const imgAttrs = buildResponsiveImageAttrs(m.url, '40px', [80, 160]);
                      return (
                        <img
                          src={imgAttrs.src}
                          srcSet={imgAttrs.srcSet}
                          sizes={imgAttrs.sizes}
                          alt={m.altText}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      );
                    })()}
                  </button>
                ))}
              </div>
            )}
            {panelError && <p className="text-xs text-red-700">{panelError}</p>}
          </div>
        )}

        {activePanel === 'affiliate' && (
          <div className="bg-[#FAF7F4] border-t border-[#EFE8E1] px-4 py-3 flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={affiliateLabel}
              onChange={(e) => setAffiliateLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyAffiliateButton();
                }
              }}
              placeholder="Button text"
              className="px-3.5 py-1.5 bg-white border border-[#DFD5CA] rounded-full text-xs w-48"
            />
            <input
              type="url"
              value={affiliateUrl}
              onChange={(e) => setAffiliateUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyAffiliateButton();
                }
              }}
              placeholder="https://www.amazon.com/dp/..."
              className="px-3.5 py-1.5 bg-white border border-[#DFD5CA] rounded-full text-xs flex-1 min-w-[200px]"
            />
            <div
              role="group"
              aria-label="Affiliate link follow attribute"
              className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-white border border-[#DFD5CA]"
            >
              {(
                [
                  { id: 'sponsored' as const, label: 'Sponsored' },
                  { id: 'nofollow' as const, label: 'Nofollow' },
                  { id: 'dofollow' as const, label: 'Dofollow' },
                ]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAffiliateRelMode(opt.id)}
                  aria-pressed={affiliateRelMode === opt.id}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                    affiliateRelMode === opt.id
                      ? 'bg-[#A56572] text-white'
                      : 'text-[#6A615A] hover:text-[#34312F]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={applyAffiliateButton}
              className="px-4 py-1.5 rounded-full bg-[#A56572] text-white text-xs font-medium hover:bg-[#925562] cursor-pointer"
            >
              Insert Button
            </button>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              aria-label="Close affiliate bar"
              className="p-1 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            {panelError && <p className="w-full text-xs text-red-700">{panelError}</p>}
          </div>
        )}

        {activePanel === 'table' && (
          <div className="bg-[#FAF7F4] border-t border-[#EFE8E1] px-4 py-3 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-[#6A615A]">Rows</span>
              <button
                type="button"
                onClick={() => setTableRows((r) => Math.max(1, r - 1))}
                aria-label="Fewer rows"
                className="h-7 w-7 rounded-full border border-[#DFD5CA] bg-white text-[#34312F] hover:border-[#A56572] text-xs font-semibold cursor-pointer"
              >
                −
              </button>
              <span className="w-6 text-center text-xs font-semibold text-[#34312F] tabular-nums">
                {tableRows}
              </span>
              <button
                type="button"
                onClick={() => setTableRows((r) => Math.min(15, r + 1))}
                aria-label="More rows"
                className="h-7 w-7 rounded-full border border-[#DFD5CA] bg-white text-[#34312F] hover:border-[#A56572] text-xs font-semibold cursor-pointer"
              >
                +
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-[#6A615A]">Cols</span>
              <button
                type="button"
                onClick={() => setTableCols((c) => Math.max(1, c - 1))}
                aria-label="Fewer columns"
                className="h-7 w-7 rounded-full border border-[#DFD5CA] bg-white text-[#34312F] hover:border-[#A56572] text-xs font-semibold cursor-pointer"
              >
                −
              </button>
              <span className="w-6 text-center text-xs font-semibold text-[#34312F] tabular-nums">
                {tableCols}
              </span>
              <button
                type="button"
                onClick={() => setTableCols((c) => Math.min(8, c + 1))}
                aria-label="More columns"
                className="h-7 w-7 rounded-full border border-[#DFD5CA] bg-white text-[#34312F] hover:border-[#A56572] text-xs font-semibold cursor-pointer"
              >
                +
              </button>
            </div>

            <div className="flex items-center gap-1">
              {[
                { r: 2, c: 2 },
                { r: 4, c: 2 },
                { r: 3, c: 3 },
                { r: 4, c: 4 },
              ].map((preset) => (
                <button
                  key={`${preset.r}x${preset.c}`}
                  type="button"
                  onClick={() => {
                    setTableRows(preset.r);
                    setTableCols(preset.c);
                  }}
                  className={`px-2 py-1 rounded-full text-[10px] font-medium border cursor-pointer transition-colors ${
                    tableRows === preset.r && tableCols === preset.c
                      ? 'bg-[#F4E8E5] border-[#A56572]/50 text-[#A56572]'
                      : 'bg-white border-[#E4D8CC] text-[#6A615A] hover:text-[#34312F]'
                  }`}
                >
                  {preset.r}×{preset.c}
                </button>
              ))}
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#5E5751] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={tableHeaderRow}
                onChange={(e) => setTableHeaderRow(e.target.checked)}
                className="rounded border-[#D4C7BA] text-[#A56572] focus:ring-[#A56572]"
              />
              Header row
            </label>

            <button
              type="button"
              onClick={() => applyInsertTable()}
              className="px-4 py-1.5 rounded-full bg-[#A56572] text-white text-xs font-medium hover:bg-[#925562] cursor-pointer"
            >
              Insert {tableRows}×{tableCols} Table
            </button>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              aria-label="Close table bar"
              className="p-1 text-[#7B736C] hover:text-[#34312F] cursor-pointer ml-auto"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Contextual Row/Column Controls when cursor is inside a table */}
        {!sourceMode && toolbarState.inTable && (
          <div className="bg-[#F6EFE9] border-t border-[#E6DCD4] px-3.5 py-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] uppercase tracking-[0.12em] font-semibold text-[#A56572] mr-1">
              Table
            </span>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleTableAction('addRowAbove')}
              className="px-2.5 py-1 rounded-full bg-white border border-[#E2D6CA] hover:border-[#A56572] text-[11px] font-medium text-[#34312F] cursor-pointer"
            >
              + Row above
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleTableAction('addRowBelow')}
              className="px-2.5 py-1 rounded-full bg-white border border-[#E2D6CA] hover:border-[#A56572] text-[11px] font-medium text-[#34312F] cursor-pointer"
            >
              + Row below
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleTableAction('deleteRow')}
              className="px-2.5 py-1 rounded-full bg-white border border-[#E2D6CA] hover:border-[#B84A4A] hover:text-[#B84A4A] text-[11px] font-medium text-[#5E5751] cursor-pointer"
            >
              − Row
            </button>
            <span className="h-3.5 w-px bg-[#DFD5CA] mx-0.5" aria-hidden="true" />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleTableAction('addColLeft')}
              className="px-2.5 py-1 rounded-full bg-white border border-[#E2D6CA] hover:border-[#A56572] text-[11px] font-medium text-[#34312F] cursor-pointer"
            >
              + Col left
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleTableAction('addColRight')}
              className="px-2.5 py-1 rounded-full bg-white border border-[#E2D6CA] hover:border-[#A56572] text-[11px] font-medium text-[#34312F] cursor-pointer"
            >
              + Col right
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleTableAction('deleteCol')}
              className="px-2.5 py-1 rounded-full bg-white border border-[#E2D6CA] hover:border-[#B84A4A] hover:text-[#B84A4A] text-[11px] font-medium text-[#5E5751] cursor-pointer"
            >
              − Col
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleTableAction('deleteTable')}
              title="Delete entire table"
              className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-[#EED2D2] hover:bg-[#FDF2F2] text-[11px] font-medium text-[#B84A4A] cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Delete</span>
            </button>
          </div>
        )}

        {/* Contextual Link Controls when cursor is inside a link */}
        {!sourceMode && toolbarState.activeLinkHref && activePanel !== 'link' && (
          <div className="bg-[#F6EFE9] border-t border-[#E6DCD4] px-3.5 py-2 flex flex-wrap items-center gap-2">
            <span className="text-[10px] uppercase tracking-[0.12em] font-semibold text-[#A56572]">
              Link
            </span>
            <span
              title={toolbarState.activeLinkHref}
              className="text-[11px] font-mono text-[#6A615A] truncate max-w-[180px] sm:max-w-[240px]"
            >
              {toolbarState.activeLinkHref}
            </span>
            <div
              role="group"
              aria-label="Toggle active link follow attribute"
              className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-white border border-[#E2D6CA]"
            >
              {(
                [
                  { id: 'dofollow' as const, label: 'Dofollow' },
                  { id: 'nofollow' as const, label: 'Nofollow' },
                  { id: 'sponsored' as const, label: 'Sponsored' },
                ]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleActiveLinkRelChange(opt.id)}
                  aria-pressed={toolbarState.activeLinkRelMode === opt.id}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                    toolbarState.activeLinkRelMode === opt.id
                      ? 'bg-[#A56572] text-white'
                      : 'text-[#6A615A] hover:text-[#34312F]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => openPanel('link', true)}
                className="px-2.5 py-1 rounded-full bg-white border border-[#E2D6CA] hover:border-[#A56572] text-[11px] font-medium text-[#34312F] cursor-pointer"
              >
                Edit
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleUnlink}
                className="px-2.5 py-1 rounded-full bg-white border border-[#EED2D2] hover:bg-[#FDF2F2] text-[11px] font-medium text-[#B84A4A] cursor-pointer"
              >
                Unlink
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Editor Surface */}
      {sourceMode ? (
        <textarea
          rows={18}
          value={value}
          onChange={(e) => {
            lastEmittedRef.current = e.target.value;
            onChange(e.target.value);
          }}
          placeholder="<p>Write your editorial review narrative here...</p>"
          className="w-full p-6 sm:p-8 text-sm text-[#34312F] font-mono leading-[1.7] focus:outline-none min-h-[480px] rounded-b-3xl block"
        />
      ) : (
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={syncHtmlFromDom}
          onPaste={handlePaste}
          onClick={handleEditorClick}
          onBlur={saveSelection}
          onKeyUp={saveSelection}
          onMouseUp={saveSelection}
          aria-label="Article content editor"
          className="editorial-prose px-7 py-8 sm:px-10 sm:py-10 min-h-[500px] max-w-none focus:outline-none text-[16px] leading-[1.82] text-[#34312F] [&_img]:max-w-md [&_img]:cursor-pointer rounded-b-3xl"
        />
      )}

      <UnsplashImagePickerModal
        open={unsplashOpen}
        onClose={() => setUnsplashOpen(false)}
        onInsert={({ url, alt, caption }) => applyImage(url, alt, caption)}
        onSavedToLibrary={onMediaUploaded}
      />
    </div>
  );
}
