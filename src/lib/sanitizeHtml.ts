import { stripEmDashes } from './textNormalize';
import { buildResponsiveImageAttrs } from './responsiveImages';

const ALLOWED_TAGS = new Set([
  'P',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'STRONG',
  'B',
  'EM',
  'I',
  'U',
  'S',
  'DEL',
  'SUB',
  'SUP',
  'MARK',
  'SMALL',
  'CODE',
  'PRE',
  'UL',
  'OL',
  'LI',
  'BLOCKQUOTE',
  'BR',
  'HR',
  'A',
  'IMG',
  'FIGURE',
  'FIGCAPTION',
  'TABLE',
  'THEAD',
  'TBODY',
  'TR',
  'TH',
  'TD',
  'DIV',
  'SPAN',
]);

const REMOVE_COMPLETELY = new Set([
  'SCRIPT',
  'STYLE',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'SVG',
  'FORM',
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'BUTTON',
  'META',
  'LINK',
  'BASE',
  'NOSCRIPT',
]);

export function sanitizeEditorialHtml(dirtyHtml: string): string {
  if (!dirtyHtml) return '';
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return dirtyHtml.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(dirtyHtml, 'text/html');

  const cleanNode = (node: Element) => {
    const children = Array.from(node.children);
    for (const child of children) {
      if (REMOVE_COMPLETELY.has(child.tagName)) {
        child.remove();
        continue;
      }

      // Downgrade pasted H1 to H2 so article preserves heading hierarchy without losing text
      if (child.tagName === 'H1') {
        const h2 = doc.createElement('h2');
        while (child.firstChild) {
          h2.appendChild(child.firstChild);
        }
        child.replaceWith(h2);
        cleanNode(h2);
        continue;
      }

      // Unwrap benign structural tags (section, article, main, header, font, etc.) preserving children
      if (!ALLOWED_TAGS.has(child.tagName)) {
        cleanNode(child);
        const frag = doc.createDocumentFragment();
        while (child.firstChild) {
          frag.appendChild(child.firstChild);
        }
        child.replaceWith(frag);
        continue;
      }

      const isAnchor = child.tagName === 'A';
      const rawHref = isAnchor ? (child.getAttribute('href') || '').trim() : '';
      const rawRel = isAnchor ? child.getAttribute('rel') : null;
      const isAffiliateBtn = isAnchor && (child.getAttribute('class') || '').includes('affiliate-btn');

      // Strip all unsafe attributes
      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim();

        if (name.startsWith('on') || name === 'style') {
          child.removeAttribute(attr.name);
          continue;
        }

        if (isAnchor && name === 'href') {
          const safe = val.startsWith('/') || /^https?:\/\//i.test(val) || val.startsWith('#');
          if (!safe) {
            child.removeAttribute('href');
          }
          continue;
        }

        if (child.tagName === 'IMG' && (name === 'src' || name === 'alt' || name === 'srcset' || name === 'sizes')) {
          if (name === 'src') {
            const safe = val.startsWith('/') || /^https?:\/\//i.test(val);
            if (!safe) child.removeAttribute('src');
            child.setAttribute('referrerpolicy', 'no-referrer');
            if (!child.getAttribute('loading')) child.setAttribute('loading', 'lazy');
            if (!child.getAttribute('decoding')) child.setAttribute('decoding', 'async');
          } else if (name === 'alt') {
            child.setAttribute('alt', stripEmDashes(attr.value));
          } else if (name === 'srcset') {
            const safeParts = val
              .split(',')
              .map((part) => part.trim())
              .filter((part) => {
                const urlToken = part.split(/\s+/)[0] || '';
                return urlToken.startsWith('/') || /^https?:\/\//i.test(urlToken);
              });
            if (safeParts.length > 0) {
              child.setAttribute('srcset', safeParts.join(', '));
            } else {
              child.removeAttribute('srcset');
            }
          }
          continue;
        }

        if (name === 'class' && isAnchor && val.includes('affiliate-btn')) {
          continue;
        }

        if (!['href', 'target', 'rel', 'src', 'alt', 'srcset', 'sizes', 'referrerpolicy', 'loading', 'decoding'].includes(name)) {
          child.removeAttribute(attr.name);
        }
      }

      if (child.tagName === 'IMG') {
        const currentSrc = (child.getAttribute('src') || '').trim();
        if (currentSrc) {
          const responsive = buildResponsiveImageAttrs(currentSrc, '(max-width: 768px) 100vw, 760px');
          if (responsive.src !== currentSrc) {
            child.setAttribute('src', responsive.src);
          }
          if (!child.getAttribute('srcset') && responsive.srcSet) {
            child.setAttribute('srcset', responsive.srcSet);
          }
          if (!child.getAttribute('sizes') && responsive.sizes) {
            child.setAttribute('sizes', responsive.sizes);
          }
        }
        if (!child.getAttribute('loading')) child.setAttribute('loading', 'lazy');
        if (!child.getAttribute('decoding')) child.setAttribute('decoding', 'async');
        if (!child.getAttribute('referrerpolicy')) child.setAttribute('referrerpolicy', 'no-referrer');
      }

      // Normalize anchor target & rel cleanly without overwriting author's dofollow/nofollow choice
      if (isAnchor) {
        const finalHref = (child.getAttribute('href') || rawHref).trim();
        const isExternal = /^https?:\/\//i.test(finalHref);
        const ALLOWED_REL = new Set(['nofollow', 'sponsored', 'ugc', 'noopener', 'noreferrer']);
        const parsedTokens =
          rawRel !== null
            ? rawRel
                .toLowerCase()
                .split(/\s+/)
                .filter((t) => ALLOWED_REL.has(t))
            : [];

        if (isExternal && child.hasAttribute('href')) {
          child.setAttribute('target', '_blank');
          const relSet = new Set<string>(['noopener', 'noreferrer']);
          if (rawRel !== null) {
            // Respect explicit author choice (if 'nofollow' was omitted, link stays dofollow)
            parsedTokens.forEach((t) => {
              if (t !== 'noopener' && t !== 'noreferrer') relSet.add(t);
            });
          } else if (isAffiliateBtn) {
            relSet.add('sponsored');
            relSet.add('nofollow');
          }
          child.setAttribute('rel', Array.from(relSet).join(' '));
        } else if (rawRel !== null) {
          // Allow explicit nofollow/sponsored on relative links if set
          const relTokens = parsedTokens.filter((t) => t !== 'noopener' && t !== 'noreferrer');
          if (relTokens.length > 0) {
            child.setAttribute('rel', Array.from(new Set(relTokens)).join(' '));
          } else {
            child.removeAttribute('rel');
          }
        }
      }

      cleanNode(child);
    }
  };

  const cleanTextNodes = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.nodeValue) {
        const cleaned = stripEmDashes(node.nodeValue);
        if (cleaned !== node.nodeValue) node.nodeValue = cleaned;
      }
      return;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const tag = (node as Element).tagName;
      if (tag === 'CODE' || tag === 'PRE') return;
    }
    for (const child of Array.from(node.childNodes)) {
      cleanTextNodes(child);
    }
  };

  cleanNode(doc.body);
  cleanTextNodes(doc.body);
  return doc.body.innerHTML;
}
