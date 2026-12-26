import type { HeadScanResult, LinkHealthResult } from './affiliateHealth';

export interface UrlFixProposal {
  originalUrl: string;
  fixedUrl: string;
  reasons: string[];
  hasRedirectFix: boolean;
}

const KNOWN_MULTI_PART_TLDS = new Set([
  'co.uk',
  'org.uk',
  'com.au',
  'co.jp',
  'com.br',
  'co.in',
]);

function extractBareHost(hostname: string): string {
  return hostname.toLowerCase().replace(/\.+$/, '').replace(/^www\./, '');
}

function getRootDomain(hostname: string): string {
  const bare = extractBareHost(hostname);
  const parts = bare.split('.').filter(Boolean);
  if (parts.length <= 2) return bare;
  const lastTwo = parts.slice(-2).join('.');
  if (KNOWN_MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

function addUniqueReason(reasons: string[], label: string): void {
  if (!reasons.includes(label)) {
    reasons.push(label);
  }
}

function cleanQueryString(rawQuery: string, reasons: string[]): string {
  if (!rawQuery) return '';
  let q = rawQuery;

  // Replace stray embedded '?' with '&'
  if (q.includes('?')) {
    q = q.replace(/\?/g, '&');
    addUniqueReason(reasons, 'Fixed extra ? in query');
  }

  // Collapse repeated '&&'
  if (/&{2,}/.test(q)) {
    q = q.replace(/&{2,}/g, '&');
    addUniqueReason(reasons, 'Removed duplicate &&');
  }

  // Trim leading/trailing '&'
  if (q.startsWith('&') || q.endsWith('&')) {
    q = q.replace(/^&+|&+$/g, '');
    addUniqueReason(reasons, 'Trimmed stray & separator');
  }

  if (!q) {
    addUniqueReason(reasons, 'Removed empty query string');
    return '';
  }

  // Deduplicate exact key=value pairs while preserving parameter order and tracking tags
  const parts = q.split('&');
  const seenExact = new Set<string>();
  const deduped: string[] = [];
  let removedDup = false;
  for (const part of parts) {
    if (!part) continue;
    if (seenExact.has(part)) {
      removedDup = true;
      continue;
    }
    seenExact.add(part);
    deduped.push(part);
  }
  if (removedDup) {
    addUniqueReason(reasons, 'Removed duplicate query parameter');
  }

  return deduped.join('&');
}

function checkCanonicalRedirectTarget(
  currentUrl: string,
  redirectCandidate: string
): { fixedUrl: string; reasons: string[] } | null {
  if (!redirectCandidate || !isSafeHttpUrl(currentUrl) || !isSafeHttpUrl(redirectCandidate)) {
    return null;
  }

  let cur: URL;
  let red: URL;
  try {
    cur = new URL(currentUrl);
    red = new URL(redirectCandidate);
  } catch {
    return null;
  }

  // Never replace a URL with a different root domain (protects shorteners like link.amazon / amzn.to)
  if (getRootDomain(cur.hostname) !== getRootDomain(red.hostname)) {
    return null;
  }
  if (extractBareHost(cur.hostname) !== extractBareHost(red.hostname)) {
    return null;
  }

  const curPathNoSlash = cur.pathname.replace(/\/+$/, '') || '/';
  const redPathNoSlash = red.pathname.replace(/\/+$/, '') || '/';
  if (curPathNoSlash !== redPathNoSlash) {
    return null;
  }

  // Ensure redirect preserves any affiliate tracking parameters from the original URL
  for (const [k, v] of cur.searchParams.entries()) {
    if (['tag', 'linkcode', 'ascsubtag', 'subid', 'ref'].includes(k.toLowerCase())) {
      if (red.searchParams.get(k) !== v) {
        return null;
      }
    }
  }

  if (cur.search !== red.search) {
    return null;
  }

  const reasons: string[] = [];
  if (cur.protocol === 'http:' && red.protocol === 'https:') {
    reasons.push('Upgraded HTTP redirect to HTTPS');
  }
  if (cur.hostname.toLowerCase() !== red.hostname.toLowerCase()) {
    reasons.push('Aligned canonical www subdomain');
  }
  if (cur.pathname !== red.pathname) {
    if (red.pathname.endsWith('/') && !cur.pathname.endsWith('/')) {
      reasons.push('Added canonical trailing slash');
    } else if (!red.pathname.endsWith('/') && cur.pathname.endsWith('/')) {
      reasons.push('Removed redundant trailing slash');
    } else {
      reasons.push('Normalized redirect path');
    }
  }

  if (reasons.length === 0) return null;

  const finalStr = red.toString();
  if (finalStr === currentUrl) return null;
  return { fixedUrl: finalStr, reasons };
}

export function analyzeAffiliateUrlFix(
  rawUrl: string,
  options?: {
    headResult?: HeadScanResult;
    healthResult?: LinkHealthResult;
  }
): UrlFixProposal | null {
  const originalUrl = rawUrl ?? '';
  if (!originalUrl.trim()) return null;

  let candidate = originalUrl;
  const reasons: string[] = [];

  // 1. Strip zero-width chars, newlines, tabs, and surrounding whitespace
  const strippedInvisible = candidate.replace(/[\u200B-\u200D\uFEFF\r\n\t]+/g, '');
  if (strippedInvisible !== candidate) {
    candidate = strippedInvisible;
    addUniqueReason(reasons, 'Removed stray whitespace/invisible chars');
  }

  const trimmed = candidate.trim();
  if (trimmed !== candidate) {
    candidate = trimmed;
    addUniqueReason(reasons, 'Trimmed surrounding spaces');
  }

  // 2. Remove stray wrapping quotes or trailing punctuation
  if ((candidate.startsWith('"') && candidate.endsWith('"')) || (candidate.startsWith("'") && candidate.endsWith("'"))) {
    candidate = candidate.slice(1, -1).trim();
    addUniqueReason(reasons, 'Removed wrapping quotes');
  }
  const withoutTrailingNoise = candidate.replace(/["',;]+$/, '');
  if (withoutTrailingNoise !== candidate) {
    candidate = withoutTrailingNoise;
    addUniqueReason(reasons, 'Removed stray trailing punctuation');
  }

  // 3. Fix common scheme typos and missing protocols
  const schemeFixed = candidate
    .replace(/^htts:\/+/i, 'https://')
    .replace(/^htps:\/+/i, 'https://')
    .replace(/^htp:\/+/i, 'http://')
    .replace(/^https?;\/+/i, (m) => (m.toLowerCase().startsWith('https') ? 'https://' : 'http://'))
    .replace(/^(https?):\/([^/])/i, '$1://$2')
    .replace(/^(https?):\/\/{2,}/i, '$1://');
  if (schemeFixed !== candidate) {
    candidate = schemeFixed;
    addUniqueReason(reasons, 'Repaired URL protocol');
  }

  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
    addUniqueReason(reasons, 'Added missing https: protocol');
  } else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/|\?|#|$)/i.test(candidate)) {
      candidate = `https://${candidate}`;
      addUniqueReason(reasons, 'Added missing https:// prefix');
    } else {
      return null;
    }
  }

  // Parse structurally
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  // Only allow safe HTTP/HTTPS URLs without embedded credentials
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username ||
    parsed.password
  ) {
    return null;
  }

  // 4. Remove trailing dot on hostname (e.g. amazon.com.)
  if (parsed.hostname.endsWith('.')) {
    parsed.hostname = parsed.hostname.replace(/\.+$/, '');
    addUniqueReason(reasons, 'Removed trailing dot from host');
  }

  // 5. Collapse duplicate slashes in pathname (e.g. //dp//B0...)
  const collapsedPath = parsed.pathname.replace(/\/{2,}/g, '/');
  if (collapsedPath !== parsed.pathname) {
    parsed.pathname = collapsedPath;
    addUniqueReason(reasons, 'Collapsed duplicate slashes');
  }

  // 6. Clean query string anomalies
  const rawQuery = candidate.includes('?')
    ? candidate.slice(candidate.indexOf('?') + 1).split('#')[0]
    : '';
  const cleanedQuery = cleanQueryString(rawQuery, reasons);

  // 7. Clean empty trailing hash
  const rawHash = candidate.includes('#') ? candidate.slice(candidate.indexOf('#')) : '';
  const cleanedHash = rawHash === '#' ? '' : rawHash;
  if (rawHash === '#') {
    addUniqueReason(reasons, 'Removed empty # fragment');
  }

  // Rebuild URL cleanly preserving raw query encoding
  const basePath = `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  const queryPart = cleanedQuery ? `?${cleanedQuery}` : '';
  if (candidate.endsWith('?') && !cleanedQuery) {
    addUniqueReason(reasons, 'Removed trailing ?');
  }
  candidate = `${basePath}${queryPart}${cleanedHash}`;

  // 8. Check canonical redirect hints from Quick HEAD Scan or Full GET Health Check
  let hasRedirectFix = false;
  const redirectTargets = [
    options?.headResult?.statusClass === '3xx' && options.headResult.url === rawUrl.trim()
      ? options.headResult.location
      : '',
    options?.healthResult?.redirectCount && options.healthResult.url === rawUrl.trim()
      ? options.healthResult.finalUrl
      : '',
  ].filter(Boolean);

  for (const target of redirectTargets) {
    const redFix = checkCanonicalRedirectTarget(candidate, target);
    if (redFix) {
      candidate = redFix.fixedUrl;
      redFix.reasons.forEach((r) => addUniqueReason(reasons, r));
      hasRedirectFix = true;
      break;
    }
  }

  // 9. If no redirect demanded a trailing slash, strip redundant trailing slash on non-root paths
  if (!hasRedirectFix) {
    try {
      const after = new URL(candidate);
      if (after.pathname.length > 1 && after.pathname.endsWith('/')) {
        const trimmedPath = after.pathname.replace(/\/+$/, '') || '/';
        const nextHash = after.hash;
        const nextQuery = candidate.includes('?')
          ? candidate.slice(candidate.indexOf('?')).split('#')[0]
          : '';
        candidate = `${after.protocol}//${after.host}${trimmedPath}${nextQuery}${nextHash}`;
        addUniqueReason(reasons, 'Removed trailing slash');
      }
    } catch {
      // Skip if unexpected
    }
  }

  // 10. Upgrade plain http:// to https:// on known retail/shortener hosts if still http
  try {
    const checkProto = new URL(candidate);
    if (checkProto.protocol === 'http:') {
      const root = getRootDomain(checkProto.hostname);
      if (
        root.startsWith('amazon.') ||
        ['link.amazon', 'amzlinks.in', 'amzn.to', 'a.co', 'liketk.it', 'rstyle.me'].includes(root)
      ) {
        checkProto.protocol = 'https:';
        candidate = checkProto.toString();
        addUniqueReason(reasons, 'Upgraded HTTP to HTTPS');
      }
    }
  } catch {
    // Ignore
  }

  if (reasons.length === 0 || candidate === originalUrl) {
    return null;
  }

  if (!isSafeHttpUrl(candidate)) {
    return null;
  }

  return {
    originalUrl,
    fixedUrl: candidate,
    reasons,
    hasRedirectFix,
  };
}
