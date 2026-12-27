import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import zlib from 'node:zlib';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    ...(import.meta.dirname ? [path.resolve(import.meta.dirname, 'firebase-applet-config.json')] : []),
  ];
  for (const configPath of candidates) {
    try {
      if (fs.existsSync(configPath)) {
        return JSON.parse(fs.readFileSync(configPath, 'utf-8')) as FirebaseAppletConfig;
      }
    } catch {
      // Try next candidate
    }
  }
  return { projectId: '', apiKey: '', firestoreDatabaseId: '' };
}

const firebaseConfig = loadFirebaseConfig();

function resolveUploadsDir(): string {
  const preferred = path.resolve(process.cwd(), 'uploads');
  try {
    if (!fs.existsSync(preferred)) {
      fs.mkdirSync(preferred, { recursive: true });
    }
    return preferred;
  } catch {
    const fallback = path.resolve(os.tmpdir(), 'softlifepicks-uploads');
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

const uploadsDir = resolveUploadsDir();

const allowedMimeToInfo: Record<string, { ext: string; canonicalMime: string }> = {
  'image/jpeg': { ext: '.jpg', canonicalMime: 'image/jpeg' },
  'image/jpg': { ext: '.jpg', canonicalMime: 'image/jpeg' },
  'image/pjpeg': { ext: '.jpg', canonicalMime: 'image/jpeg' },
  'image/png': { ext: '.png', canonicalMime: 'image/png' },
  'image/x-png': { ext: '.png', canonicalMime: 'image/png' },
  'image/webp': { ext: '.webp', canonicalMime: 'image/webp' },
  'image/gif': { ext: '.gif', canonicalMime: 'image/gif' },
  'image/svg+xml': { ext: '.svg', canonicalMime: 'image/svg+xml' },
  'image/avif': { ext: '.avif', canonicalMime: 'image/avif' },
  'image/bmp': { ext: '.bmp', canonicalMime: 'image/bmp' },
  'image/x-ms-bmp': { ext: '.bmp', canonicalMime: 'image/bmp' },
  'image/x-icon': { ext: '.ico', canonicalMime: 'image/x-icon' },
  'image/vnd.microsoft.icon': { ext: '.ico', canonicalMime: 'image/vnd.microsoft.icon' },
  'image/ico': { ext: '.ico', canonicalMime: 'image/x-icon' },
  'image/tiff': { ext: '.tiff', canonicalMime: 'image/tiff' },
  'image/x-tiff': { ext: '.tiff', canonicalMime: 'image/tiff' },
  'image/apng': { ext: '.apng', canonicalMime: 'image/apng' },
  'image/heic': { ext: '.heic', canonicalMime: 'image/heic' },
  'image/heif': { ext: '.heif', canonicalMime: 'image/heif' },
  'image/jxl': { ext: '.jxl', canonicalMime: 'image/jxl' },
};

const allowedExtToInfo: Record<string, { ext: string; canonicalMime: string }> = {
  '.jpg': { ext: '.jpg', canonicalMime: 'image/jpeg' },
  '.jpeg': { ext: '.jpg', canonicalMime: 'image/jpeg' },
  '.jfif': { ext: '.jpg', canonicalMime: 'image/jpeg' },
  '.pjpeg': { ext: '.jpg', canonicalMime: 'image/jpeg' },
  '.png': { ext: '.png', canonicalMime: 'image/png' },
  '.webp': { ext: '.webp', canonicalMime: 'image/webp' },
  '.gif': { ext: '.gif', canonicalMime: 'image/gif' },
  '.svg': { ext: '.svg', canonicalMime: 'image/svg+xml' },
  '.avif': { ext: '.avif', canonicalMime: 'image/avif' },
  '.bmp': { ext: '.bmp', canonicalMime: 'image/bmp' },
  '.ico': { ext: '.ico', canonicalMime: 'image/x-icon' },
  '.tif': { ext: '.tiff', canonicalMime: 'image/tiff' },
  '.tiff': { ext: '.tiff', canonicalMime: 'image/tiff' },
  '.apng': { ext: '.apng', canonicalMime: 'image/apng' },
  '.heic': { ext: '.heic', canonicalMime: 'image/heic' },
  '.heif': { ext: '.heif', canonicalMime: 'image/heif' },
  '.jxl': { ext: '.jxl', canonicalMime: 'image/jxl' },
};

function resolveUploadImageInfo(
  mimetype: string,
  originalname: string
): { ext: string; canonicalMime: string } | null {
  const cleanMime = (mimetype || '').split(';')[0].trim().toLowerCase();
  if (cleanMime && allowedMimeToInfo[cleanMime]) {
    return allowedMimeToInfo[cleanMime];
  }
  if (!cleanMime || cleanMime === 'application/octet-stream' || cleanMime === 'binary/octet-stream') {
    const rawExt = path.extname(originalname || '').toLowerCase();
    if (rawExt && allowedExtToInfo[rawExt]) {
      return allowedExtToInfo[rawExt];
    }
  }
  return null;
}

function sanitizeSvgBuffer(buf: Buffer): Buffer | null {
  const raw = buf.toString('utf-8').replace(/^\uFEFF/, '');
  if (!/<svg[\s>]/i.test(raw)) {
    return null;
  }
  const cleaned = raw
    .replace(/<\s*(script|foreignObject|iframe|object|embed)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|foreignObject|iframe|object|embed|meta|base)\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(
      /\s+(?:href|xlink:href|src|action|formaction)\s*=\s*(?:"\s*(?:javascript|vbscript|data:(?!image\/(?:png|jpeg|jpg|webp|gif|avif|bmp|x-icon|tiff)))[^"]*"|'\s*(?:javascript|vbscript|data:(?!image\/(?:png|jpeg|jpg|webp|gif|avif|bmp|x-icon|tiff)))[^']*')/gi,
      ''
    );
  return Buffer.from(cleaned, 'utf-8');
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB
  },
  fileFilter: (_req, file, cb) => {
    if (resolveUploadImageInfo(file.mimetype, file.originalname)) {
      cb(null, true);
    } else {
      cb(
        new Error(
          'Unsupported image format. Please upload JPG, JPEG, PNG, WebP, GIF, SVG, AVIF, BMP, ICO, TIFF, APNG, HEIC, or JXL.'
        )
      );
    }
  },
});

async function verifyFirebaseBearerToken(req: Request): Promise<{ uid: string; email: string } | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId || !user?.email || !user?.emailVerified) {
      return null;
    }
    return { uid: user.localId, email: user.email };
  } catch {
    return null;
  }
}

async function verifyAuthorizedEditorOrAdmin(
  req: Request
): Promise<{ uid: string; email: string; role: string } | null> {
  const verifiedUser = await verifyFirebaseBearerToken(req);
  if (!verifiedUser) return null;

  const authHeader = req.headers.authorization || '';
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
  if (!idToken) return null;

  // Bootstrapped owner email check
  if (verifiedUser.email.toLowerCase() === 'team.monirretoucher@gmail.com') {
    return { ...verifiedUser, role: 'super_admin' };
  }

  if (!firebaseConfig.projectId || !firebaseConfig.firestoreDatabaseId) {
    return null;
  }

  try {
    const keyParam = firebaseConfig.apiKey ? `?key=${encodeURIComponent(firebaseConfig.apiKey)}` : '';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/users/${encodeURIComponent(verifiedUser.uid)}${keyParam}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) return null;
    const docData = (await resp.json()) as FirestoreDocument;
    const role = docData.fields?.role?.stringValue || '';
    const status = docData.fields?.status?.stringValue || '';
    if (status !== 'active' || (role !== 'super_admin' && role !== 'editor')) {
      return null;
    }
    return { ...verifiedUser, role };
  } catch {
    return null;
  }
}

const affiliateHealthRateMap = new Map<string, number[]>();
const AFFILIATE_HEALTH_RATE_WINDOW_MS = 60_000;
const AFFILIATE_HEALTH_RATE_MAX_REQUESTS = 15;
const AFFILIATE_HEALTH_MAX_URLS_PER_BATCH = 50;
const AFFILIATE_HEALTH_CONCURRENCY = 5;
const AFFILIATE_HEALTH_TIMEOUT_MS = 7000;
const AFFILIATE_HEALTH_MAX_REDIRECTS = 5;

const KNOWN_REDIRECTOR_DOMAINS = new Set([
  'link.amazon',
  'amzlinks.in',
  'amzn.to',
  'amzn.in',
  'amzn.eu',
  'amzn.asia',
  'amzn.cl',
  'a.co',
  'liketk.it',
  'rstyle.me',
  'go.magik.ly',
  'bit.ly',
  'tinyurl.com',
  'tidd.ly',
  'awin1.com',
  'shareasale.com',
  'anrdoezrs.net',
  'dpbolvw.net',
  'tkqlhce.com',
  'jdoqocy.com',
  'kqzyfj.com',
  'sjv.io',
  'pxf.io',
  'shop-links.co',
  'howl.me',
  'linksynergy.com',
]);

function shouldPreferGetOverHead(hostname: string): boolean {
  const root = extractRootDomain(hostname);
  return KNOWN_REDIRECTOR_DOMAINS.has(root) || root.startsWith('amazon.');
}

function checkHealthRateLimit(uid: string): boolean {
  const now = Date.now();
  const prev = (affiliateHealthRateMap.get(uid) || []).filter(
    (ts) => now - ts < AFFILIATE_HEALTH_RATE_WINDOW_MS
  );
  if (prev.length >= AFFILIATE_HEALTH_RATE_MAX_REQUESTS) {
    affiliateHealthRateMap.set(uid, prev);
    return false;
  }
  prev.push(now);
  affiliateHealthRateMap.set(uid, prev);
  return true;
}

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return 0;
  }
  return (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0);
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  const inRange = (cidrBase: string, prefix: number): boolean => {
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    return (n & mask) === (ipv4ToInt(cidrBase) & mask);
  };
  return (
    inRange('0.0.0.0', 8) ||
    inRange('10.0.0.0', 8) ||
    inRange('100.64.0.0', 10) ||
    inRange('127.0.0.0', 8) ||
    inRange('169.254.0.0', 16) ||
    inRange('172.16.0.0', 12) ||
    inRange('192.0.0.0', 24) ||
    inRange('192.0.2.0', 24) ||
    inRange('192.168.0.0', 16) ||
    inRange('198.18.0.0', 15) ||
    inRange('198.51.100.0', 24) ||
    inRange('203.0.113.0', 24) ||
    inRange('224.0.0.0', 4) ||
    inRange('240.0.0.0', 4)
  );
}

function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;

  if (net.isIPv4(ip)) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (!net.isIPv6(ip)) {
    return true;
  }

  // Handle IPv4-mapped IPv6 addresses (::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice('::ffff:'.length);
    if (net.isIPv4(mapped)) {
      return isPrivateOrReservedIpv4(mapped);
    }
    const hexMatch = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateOrReservedIpv4(v4);
    }
  }

  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
  if (/^fe[89ab]/i.test(ip)) return true; // link-local fe80::/10
  if (ip.startsWith('ff')) return true; // multicast ff00::/8
  if (ip.startsWith('2001:db8:')) return true; // documentation
  return false;
}

function extractRootDomain(hostname: string): string {
  const clean = hostname.toLowerCase().replace(/^www\./, '');
  const parts = clean.split('.').filter(Boolean);
  if (parts.length <= 2) return clean;
  // Handle common two-part public suffixes like .co.uk, .com.au
  const lastTwo = parts.slice(-2).join('.');
  if (['co.uk', 'org.uk', 'com.au', 'co.jp', 'com.br', 'co.in'].includes(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

async function assertSafePublicUrl(rawUrl: string): Promise<{ url: URL } | { error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { error: 'Invalid destination URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { error: `Unsupported URL protocol (${parsed.protocol}).` };
  }
  if (parsed.username || parsed.password) {
    return { error: 'URLs with embedded credentials are not allowed.' };
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    return { error: `Unsupported destination port (${parsed.port}).` };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { error: 'Internal or local destination hosts cannot be checked.' };
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      return { error: 'Private or reserved IP destinations cannot be checked.' };
    }
    return { url: parsed };
  }

  try {
    const addresses = await dns.lookup(host, { all: true, verbatim: true });
    if (!addresses.length) {
      return { error: 'Domain could not be resolved (no DNS record found).' };
    }
    for (const addr of addresses) {
      if (isPrivateOrReservedIp(addr.address)) {
        return { error: 'Domain resolves to a private or reserved network address.' };
      }
    }
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'ENOTFOUND' || code === 'EAI_NONAME') {
      return { error: 'Domain not found (DNS lookup failed).' };
    }
    return { error: 'Unable to resolve destination domain.' };
  }

  return { url: parsed };
}

interface ServerLinkHealthResult {
  id: string;
  url: string;
  status: 'healthy' | 'warning' | 'broken';
  statusCode: number | null;
  finalUrl: string;
  redirectCount: number;
  latencyMs: number;
  reason: string;
  warnings: string[];
  checkedAt: string;
}

async function checkSingleAffiliateUrl(id: string, rawUrl: string): Promise<ServerLinkHealthResult> {
  const checkedAt = new Date().toISOString();
  const startedAt = Date.now();
  const trimmedUrl = (rawUrl || '').trim();
  const warnings: string[] = [];

  if (!trimmedUrl) {
    return {
      id,
      url: rawUrl,
      status: 'broken',
      statusCode: null,
      finalUrl: '',
      redirectCount: 0,
      latencyMs: 0,
      reason: 'Destination URL is empty.',
      warnings,
      checkedAt,
    };
  }

  const initialSafe = await assertSafePublicUrl(trimmedUrl);
  if ('error' in initialSafe) {
    return {
      id,
      url: trimmedUrl,
      status: 'broken',
      statusCode: null,
      finalUrl: '',
      redirectCount: 0,
      latencyMs: Date.now() - startedAt,
      reason: initialSafe.error,
      warnings,
      checkedAt,
    };
  }

  const initialUrl = initialSafe.url;
  const initialRoot = extractRootDomain(initialUrl.hostname);
  const initialHasDeepPath = initialUrl.pathname.length > 1 && initialUrl.pathname !== '/';

  let currentUrl = initialUrl;
  let redirectCount = 0;
  let lastStatusCode: number | null = null;

  const userAgent =
    'Mozilla/5.0 (compatible; SoftLifePicksLinkChecker/1.0; +https://softlifepicks.com)';

  const fetchHop = async (target: URL, method: 'HEAD' | 'GET'): Promise<globalThis.Response> => {
    const resp = await fetch(target.toString(), {
      method,
      redirect: 'manual',
      headers: {
        'User-Agent': userAgent,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(AFFILIATE_HEALTH_TIMEOUT_MS),
    });
    return resp;
  };

  try {
    for (let hop = 0; hop <= AFFILIATE_HEALTH_MAX_REDIRECTS; hop += 1) {
      let resp: globalThis.Response;
      const preferGet = shouldPreferGetOverHead(currentUrl.hostname);

      if (preferGet) {
        resp = await fetchHop(currentUrl, 'GET');
      } else {
        try {
          resp = await fetchHop(currentUrl, 'HEAD');
        } catch (headErr) {
          const isTimeout = headErr instanceof Error && headErr.name === 'TimeoutError';
          if (isTimeout) throw headErr;
          resp = await fetchHop(currentUrl, 'GET');
        }

        // Many retail sites and link shorteners return 404/405/503 to HEAD even when GET works normally
        if (resp.status >= 400) {
          void resp.body?.cancel().catch(() => {});
          resp = await fetchHop(currentUrl, 'GET');
        }
      }

      lastStatusCode = resp.status;
      const location = resp.headers.get('location');
      void resp.body?.cancel().catch(() => {});

      if (resp.status >= 300 && resp.status < 400 && location) {
        if (redirectCount >= AFFILIATE_HEALTH_MAX_REDIRECTS) {
          return {
            id,
            url: trimmedUrl,
            status: 'broken',
            statusCode: resp.status,
            finalUrl: currentUrl.toString(),
            redirectCount,
            latencyMs: Date.now() - startedAt,
            reason: `Too many redirects (exceeded ${AFFILIATE_HEALTH_MAX_REDIRECTS} hops).`,
            warnings,
            checkedAt,
          };
        }

        let nextAbsolute: string;
        try {
          nextAbsolute = new URL(location, currentUrl).toString();
        } catch {
          return {
            id,
            url: trimmedUrl,
            status: 'broken',
            statusCode: resp.status,
            finalUrl: currentUrl.toString(),
            redirectCount,
            latencyMs: Date.now() - startedAt,
            reason: 'Redirect returned an invalid Location URL.',
            warnings,
            checkedAt,
          };
        }

        const nextSafe = await assertSafePublicUrl(nextAbsolute);
        if ('error' in nextSafe) {
          return {
            id,
            url: trimmedUrl,
            status: 'broken',
            statusCode: resp.status,
            finalUrl: currentUrl.toString(),
            redirectCount,
            latencyMs: Date.now() - startedAt,
            reason: `Redirect blocked: ${nextSafe.error}`,
            warnings,
            checkedAt,
          };
        }

        currentUrl = nextSafe.url;
        redirectCount += 1;
        continue;
      }

      break;
    }
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return {
      id,
      url: trimmedUrl,
      status: 'broken',
      statusCode: lastStatusCode,
      finalUrl: currentUrl.toString(),
      redirectCount,
      latencyMs: Date.now() - startedAt,
      reason: isTimeout
        ? `Request timed out after ${AFFILIATE_HEALTH_TIMEOUT_MS / 1000}s.`
        : 'Destination could not be reached (connection error).',
      warnings,
      checkedAt,
    };
  }

  const latencyMs = Date.now() - startedAt;
  const finalUrlStr = currentUrl.toString();
  const finalRoot = extractRootDomain(currentUrl.hostname);

  // Amazon tracking tag check (runs on either original or final destination)
  const isAmazonTarget =
    finalRoot.startsWith('amazon.') || initialRoot.startsWith('amazon.');
  if (isAmazonTarget) {
    const hasTag =
      currentUrl.searchParams.has('tag') ||
      initialUrl.searchParams.has('tag') ||
      /[?&]tag=[^&]+/i.test(trimmedUrl);
    if (!hasTag) {
      warnings.push('Missing Amazon affiliate tag (?tag=)');
    }
  }

  if (redirectCount > 0) {
    const knownRedirector = KNOWN_REDIRECTOR_DOMAINS.has(initialRoot);
    if (finalRoot !== initialRoot && !knownRedirector) {
      warnings.push(`Redirected to different domain (${finalRoot})`);
    }
    const finalIsRootHome = currentUrl.pathname === '/' || currentUrl.pathname === '';
    if (initialHasDeepPath && finalIsRootHome && !knownRedirector) {
      warnings.push('Redirected to homepage (product may be discontinued)');
    }
  }

  if (latencyMs > 4000) {
    warnings.push(`Slow response (${(latencyMs / 1000).toFixed(1)}s)`);
  }

  // Classify outcome
  if (lastStatusCode !== null && lastStatusCode >= 200 && lastStatusCode < 300) {
    return {
      id,
      url: trimmedUrl,
      status: warnings.length > 0 ? 'warning' : 'healthy',
      statusCode: lastStatusCode,
      finalUrl: finalUrlStr,
      redirectCount,
      latencyMs,
      reason:
        warnings.length > 0
          ? warnings[0]
          : redirectCount > 0
            ? `Reachable after ${redirectCount} ${redirectCount === 1 ? 'redirect' : 'redirects'}`
            : 'Destination reachable',
      warnings,
      checkedAt,
    };
  }

  if (lastStatusCode !== null && [403, 429, 503, 999].includes(lastStatusCode)) {
    const botWarning = `Bot check / rate limit (HTTP ${lastStatusCode}) — verify in browser`;
    warnings.unshift(botWarning);
    return {
      id,
      url: trimmedUrl,
      status: 'warning',
      statusCode: lastStatusCode,
      finalUrl: finalUrlStr,
      redirectCount,
      latencyMs,
      reason: botWarning,
      warnings,
      checkedAt,
    };
  }

  return {
    id,
    url: trimmedUrl,
    status: 'broken',
    statusCode: lastStatusCode,
    finalUrl: finalUrlStr,
    redirectCount,
    latencyMs,
    reason:
      lastStatusCode === 404
        ? 'Page not found (HTTP 404)'
        : lastStatusCode === 410
          ? 'Page permanently removed (HTTP 410)'
          : lastStatusCode !== null
            ? `Destination returned HTTP ${lastStatusCode}`
            : 'No valid response received',
    warnings,
    checkedAt,
  };
}

interface ServerHeadScanResult {
  id: string;
  url: string;
  method: 'HEAD';
  statusCode: number | null;
  statusClass: '2xx' | '3xx' | '4xx' | '5xx' | 'error';
  latencyMs: number;
  location: string;
  serverHeader: string;
  note: string;
  error: string;
  checkedAt: string;
}

const HEAD_SCAN_CONCURRENCY = 8;
const HEAD_SCAN_TIMEOUT_MS = 5000;

async function performQuickHeadCheck(id: string, rawUrl: string): Promise<ServerHeadScanResult> {
  const checkedAt = new Date().toISOString();
  const startedAt = Date.now();
  const trimmedUrl = (rawUrl || '').trim();

  if (!trimmedUrl) {
    return {
      id,
      url: rawUrl,
      method: 'HEAD',
      statusCode: null,
      statusClass: 'error',
      latencyMs: 0,
      location: '',
      serverHeader: '',
      note: '',
      error: 'Destination URL is empty.',
      checkedAt,
    };
  }

  const safeCheck = await assertSafePublicUrl(trimmedUrl);
  if ('error' in safeCheck) {
    return {
      id,
      url: trimmedUrl,
      method: 'HEAD',
      statusCode: null,
      statusClass: 'error',
      latencyMs: Date.now() - startedAt,
      location: '',
      serverHeader: '',
      note: '',
      error: safeCheck.error,
      checkedAt,
    };
  }

  const root = extractRootDomain(safeCheck.url.hostname);
  const isKnownHeadRejector = KNOWN_REDIRECTOR_DOMAINS.has(root) || root.startsWith('amazon.');

  try {
    const resp = await fetch(safeCheck.url.toString(), {
      method: 'HEAD',
      redirect: 'manual',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; SoftLifePicksHeadScanner/1.0; +https://softlifepicks.com)',
        Accept: '*/*',
      },
      signal: AbortSignal.timeout(HEAD_SCAN_TIMEOUT_MS),
    });

    const latencyMs = Date.now() - startedAt;
    const statusCode = resp.status;
    const rawLocation = resp.headers.get('location') || '';
    const serverHeader = (resp.headers.get('server') || '').slice(0, 60);
    void resp.body?.cancel().catch(() => {});

    let safeLocation = '';
    if (rawLocation) {
      try {
        const resolved = new URL(rawLocation, safeCheck.url);
        if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
          safeLocation = resolved.toString();
        }
      } catch {
        safeLocation = '';
      }
    }

    let statusClass: ServerHeadScanResult['statusClass'] = 'error';
    if (statusCode >= 200 && statusCode < 300) statusClass = '2xx';
    else if (statusCode >= 300 && statusCode < 400) statusClass = '3xx';
    else if (statusCode >= 400 && statusCode < 500) statusClass = '4xx';
    else if (statusCode >= 500 && statusCode < 600) statusClass = '5xx';

    let note = '';
    if (statusClass === '2xx') {
      note = 'HEAD responded cleanly';
    } else if (statusClass === '3xx') {
      note = safeLocation ? `Redirects to ${safeLocation}` : 'Redirect response';
    } else if (
      [400, 403, 404, 405, 406, 429, 501, 503].includes(statusCode) &&
      isKnownHeadRejector
    ) {
      note = `Host often rejects HEAD (HTTP ${statusCode}) — verify via GET`;
    } else if (statusCode === 405 || statusCode === 501) {
      note = 'Server does not allow HEAD — verify via GET';
    } else if (statusCode === 403 || statusCode === 429 || statusCode === 503) {
      note = 'Possible bot check or rate limit — verify via GET';
    } else if (statusCode === 404) {
      note = 'HEAD returned 404 — verify via GET if short link';
    } else {
      note = `HEAD returned HTTP ${statusCode}`;
    }

    return {
      id,
      url: trimmedUrl,
      method: 'HEAD',
      statusCode,
      statusClass,
      latencyMs,
      location: safeLocation,
      serverHeader,
      note,
      error: '',
      checkedAt,
    };
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return {
      id,
      url: trimmedUrl,
      method: 'HEAD',
      statusCode: null,
      statusClass: 'error',
      latencyMs: Date.now() - startedAt,
      location: '',
      serverHeader: '',
      note: '',
      error: isTimeout
        ? `HEAD timed out after ${HEAD_SCAN_TIMEOUT_MS / 1000}s.`
        : 'Connection failed during HEAD request.',
      checkedAt,
    };
  }
}

interface AffiliateCronSummary {
  total: number;
  ok2xx: number;
  redirect3xx: number;
  client4xx: number;
  server5xx: number;
  errors: number;
}

interface AffiliateCronState {
  enabled: boolean;
  intervalDays: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastRunDurationMs: number | null;
  lastRunSummary: AffiliateCronSummary | null;
  lastError: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
  results: ServerHeadScanResult[];
}

const WEEKLY_CRON_INTERVAL_DAYS = 7;
const WEEKLY_CRON_INTERVAL_MS = WEEKLY_CRON_INTERVAL_DAYS * 24 * 60 * 60 * 1000;
const WEEKLY_CRON_POLL_MS = 15 * 60 * 1000; // Check every 15 minutes
const WEEKLY_CRON_MAX_URLS = 150;

function resolveCronStatePath(): string {
  const preferredDir = path.resolve(process.cwd(), '.data');
  try {
    if (!fs.existsSync(preferredDir)) {
      fs.mkdirSync(preferredDir, { recursive: true });
    }
    return path.join(preferredDir, 'affiliate-cron-state.json');
  } catch {
    const fallbackDir = path.resolve(os.tmpdir(), 'softlifepicks-cron');
    fs.mkdirSync(fallbackDir, { recursive: true });
    return path.join(fallbackDir, 'affiliate-cron-state.json');
  }
}

const cronStatePath = resolveCronStatePath();

const DEFAULT_CRON_STATE: AffiliateCronState = {
  enabled: false,
  intervalDays: WEEKLY_CRON_INTERVAL_DAYS,
  lastRunAt: null,
  nextRunAt: null,
  lastRunDurationMs: null,
  lastRunSummary: null,
  lastError: null,
  updatedBy: null,
  updatedAt: null,
  results: [],
};

function loadCronState(): AffiliateCronState {
  try {
    if (!fs.existsSync(cronStatePath)) {
      return { ...DEFAULT_CRON_STATE };
    }
    const raw = fs.readFileSync(cronStatePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AffiliateCronState>;
    return {
      enabled: Boolean(parsed.enabled),
      intervalDays: WEEKLY_CRON_INTERVAL_DAYS,
      lastRunAt: typeof parsed.lastRunAt === 'string' ? parsed.lastRunAt : null,
      nextRunAt: typeof parsed.nextRunAt === 'string' ? parsed.nextRunAt : null,
      lastRunDurationMs:
        typeof parsed.lastRunDurationMs === 'number' && Number.isFinite(parsed.lastRunDurationMs)
          ? parsed.lastRunDurationMs
          : null,
      lastRunSummary:
        parsed.lastRunSummary && typeof parsed.lastRunSummary === 'object'
          ? parsed.lastRunSummary
          : null,
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
      updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : null,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
      results: Array.isArray(parsed.results) ? parsed.results.slice(0, WEEKLY_CRON_MAX_URLS) : [],
    };
  } catch {
    return { ...DEFAULT_CRON_STATE };
  }
}

function saveCronState(state: AffiliateCronState): void {
  try {
    const tmpPath = `${cronStatePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state), 'utf-8');
    fs.renameSync(tmpPath, cronStatePath);
  } catch {
    // Non-fatal; keep in-memory state accurate
  }
}

let affiliateCronState: AffiliateCronState = loadCronState();
let affiliateCronRunning = false;

function normalizeCompareUrlServer(url: string): string {
  return (url || '').trim().toLowerCase().replace(/\/+$/, '');
}

async function runAffiliateWeeklyCronJob(): Promise<AffiliateCronState> {
  if (affiliateCronRunning) {
    return affiliateCronState;
  }
  affiliateCronRunning = true;
  const startedAt = Date.now();

  try {
    const [linkDocs, productDocs] = await Promise.all([
      fetchPublicFirestoreCollection('affiliateLinks'),
      fetchPublicFirestoreCollection('products'),
    ]);

    const targets: Array<{ id: string; url: string }> = [];
    const linkedProductIds = new Set<string>();
    const linkedIds = new Set<string>();
    const linkedUrls = new Set<string>();

    for (const doc of linkDocs) {
      const f = doc.fields || {};
      const id = f.id?.stringValue || (doc.name ? path.basename(doc.name) : '');
      const dest = (f.destinationUrl?.stringValue || '').trim();
      const prodId = (f.productId?.stringValue || '').trim();
      if (id) linkedIds.add(id);
      if (prodId) linkedProductIds.add(prodId);
      if (dest) linkedUrls.add(normalizeCompareUrlServer(dest));
      if (id && dest) {
        targets.push({ id: `link:${id}`, url: dest });
      }
    }

    for (const doc of productDocs) {
      const f = doc.fields || {};
      const id = f.id?.stringValue || (doc.name ? path.basename(doc.name) : '');
      const dest = (f.amazonUrl?.stringValue || '').trim();
      const affLinkId = (f.affiliateLinkId?.stringValue || '').trim();
      if (!id || !dest) continue;
      if (linkedProductIds.has(id)) continue;
      if (affLinkId && linkedIds.has(affLinkId)) continue;
      if (linkedUrls.has(normalizeCompareUrlServer(dest))) continue;
      targets.push({ id: `prod:${id}`, url: dest });
    }

    const bounded = targets.slice(0, WEEKLY_CRON_MAX_URLS);
    const results: ServerHeadScanResult[] = new Array(bounded.length);
    let cursor = 0;

    const worker = async () => {
      while (cursor < bounded.length) {
        const idx = cursor;
        cursor += 1;
        const item = bounded[idx];
        results[idx] = await performQuickHeadCheck(item.id, item.url);
      }
    };

    const workers = Array.from(
      { length: Math.min(HEAD_SCAN_CONCURRENCY, Math.max(1, bounded.length)) },
      () => worker()
    );
    await Promise.all(workers);

    const summary: AffiliateCronSummary = {
      total: results.length,
      ok2xx: 0,
      redirect3xx: 0,
      client4xx: 0,
      server5xx: 0,
      errors: 0,
    };
    for (const r of results) {
      if (r.statusClass === '2xx') summary.ok2xx += 1;
      else if (r.statusClass === '3xx') summary.redirect3xx += 1;
      else if (r.statusClass === '4xx') summary.client4xx += 1;
      else if (r.statusClass === '5xx') summary.server5xx += 1;
      else summary.errors += 1;
    }

    const completedAt = new Date();
    affiliateCronState = {
      ...affiliateCronState,
      lastRunAt: completedAt.toISOString(),
      nextRunAt: affiliateCronState.enabled
        ? new Date(completedAt.getTime() + WEEKLY_CRON_INTERVAL_MS).toISOString()
        : null,
      lastRunDurationMs: Date.now() - startedAt,
      lastRunSummary: summary,
      lastError: null,
      results,
    };
    saveCronState(affiliateCronState);
  } catch (err) {
    affiliateCronState = {
      ...affiliateCronState,
      lastError: err instanceof Error ? err.message : 'Scheduled URL scan encountered an error.',
      nextRunAt: affiliateCronState.enabled
        ? new Date(Date.now() + 60 * 60 * 1000).toISOString() // Retry in 1h on transient failure
        : null,
    };
    saveCronState(affiliateCronState);
  } finally {
    affiliateCronRunning = false;
  }

  return affiliateCronState;
}

function startAffiliateWeeklyCronScheduler(): void {
  const tick = () => {
    if (!affiliateCronState.enabled || affiliateCronRunning) return;
    const nextTs = affiliateCronState.nextRunAt ? new Date(affiliateCronState.nextRunAt).getTime() : 0;
    if (!nextTs || Number.isNaN(nextTs) || Date.now() >= nextTs) {
      void runAffiliateWeeklyCronJob();
    }
  };

  // Run an initial check shortly after server startup if a weekly run is already overdue
  const startupTimer = setTimeout(tick, 15_000);
  startupTimer.unref?.();

  const intervalTimer = setInterval(tick, WEEKLY_CRON_POLL_MS);
  intervalTimer.unref?.();
}

interface FirestoreField {
  stringValue?: string;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  arrayValue?: { values?: FirestoreField[] };
  mapValue?: { fields?: Record<string, FirestoreField> };
}

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreField>;
  updateTime?: string;
}

async function fetchPublicFirestoreCollection(
  collectionName: string,
  onlyPublishedArticles = false
): Promise<FirestoreDocument[]> {
  if (!firebaseConfig.projectId || !firebaseConfig.firestoreDatabaseId) return [];
  try {
    const keyParam = firebaseConfig.apiKey ? `?key=${encodeURIComponent(firebaseConfig.apiKey)}` : '';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents:runQuery${keyParam}`;
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: collectionName }],
      limit: onlyPublishedArticles ? 1000 : 200,
    };
    if (onlyPublishedArticles) {
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'EQUAL',
          value: { stringValue: 'published' },
        },
      };
    }
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery }),
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) return [];
    const rows = (await resp.json()) as Array<{ document?: FirestoreDocument }>;
    if (!Array.isArray(rows)) return [];
    return rows.map((r) => r.document).filter((d): d is FirestoreDocument => Boolean(d));
  } catch {
    return [];
  }
}

async function fetchPublicFirestoreDoc(collectionName: string, docId: string): Promise<FirestoreDocument | null> {
  if (!firebaseConfig.projectId || !firebaseConfig.firestoreDatabaseId) return null;
  try {
    const keyParam = firebaseConfig.apiKey ? `?key=${encodeURIComponent(firebaseConfig.apiKey)}` : '';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}${keyParam}`;
    const resp = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!resp.ok) return null;
    return (await resp.json()) as FirestoreDocument;
  } catch {
    return null;
  }
}

const CANONICAL_SITE_URL = 'https://softlifepicks.com';

function getBaseUrl(_req: Request): string {
  const configured = (process.env.SITE_URL || process.env.PUBLIC_SITE_URL || '').trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  return CANONICAL_SITE_URL;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const STATIC_EXT_RE = /\.(?:js|mjs|cjs|ts|tsx|jsx|mts|cts|css|scss|map|json|png|jpe?g|webp|avif|gif|svg|ico|woff2?|ttf|eot|txt|xml|pdf)$/i;

function slugifyServer(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toSafeAbsoluteUrl(raw: string | undefined, baseUrl: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return `${baseUrl}${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function formatRssDate(dateStr?: string, fallbackIso?: string): string {
  const candidates = [dateStr, fallbackIso].filter((v): v is string => Boolean(v && v.trim()));
  for (const raw of candidates) {
    const parsed = new Date(raw.trim());
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toUTCString();
    }
  }
  return new Date().toUTCString();
}

function ensureUniqueServerSlug(baseSlug: string, used: Set<string>): string {
  const candidate = baseSlug || 'author';
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  let suffix = 2;
  while (used.has(`${candidate}-${suffix}`)) {
    suffix += 1;
  }
  const unique = `${candidate}-${suffix}`;
  used.add(unique);
  return unique;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  const COMPRESSIBLE_MIME_RE =
    /^(?:text\/(?:html|css|plain|javascript|xml)|application\/(?:javascript|x-javascript|json|xml|rss\+xml|manifest\+json)|image\/svg\+xml)(?:\s*;|$)/i;
  const MAX_COMPRESS_BYTES = 5 * 1024 * 1024;
  const MIN_COMPRESS_BYTES = 1024;

  app.use((req: Request, res: Response, next) => {
    if (req.method !== 'GET' || req.headers['x-no-compression']) {
      next();
      return;
    }
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    const encoding: 'br' | 'gzip' | null = /\bbr\b/i.test(acceptEncoding)
      ? 'br'
      : /\bgzip\b/i.test(acceptEncoding)
        ? 'gzip'
        : null;
    if (!encoding) {
      next();
      return;
    }

    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    let chunks: Buffer[] | null = null;
    let totalBytes = 0;
    let passthrough = false;

    const shouldSkipCompression = (): boolean => {
      if (passthrough) return true;
      if (res.statusCode === 204 || res.statusCode === 304 || res.statusCode < 200) return true;
      if (res.getHeader('Content-Encoding')) return true;
      const cacheControl = String(res.getHeader('Cache-Control') || '');
      if (/\bno-transform\b/i.test(cacheControl)) return true;
      const contentType = String(res.getHeader('Content-Type') || '');
      if (!contentType || !COMPRESSIBLE_MIME_RE.test(contentType)) return true;
      return false;
    };

    const flushRaw = () => {
      passthrough = true;
      if (chunks && chunks.length > 0) {
        for (const c of chunks) {
          origWrite(c);
        }
        chunks = null;
      }
    };

    res.write = ((chunk: unknown, encOrCb?: unknown, maybeCb?: unknown): boolean => {
      if (passthrough) {
        return (origWrite as (...args: unknown[]) => boolean)(chunk, encOrCb, maybeCb);
      }
      if (shouldSkipCompression()) {
        flushRaw();
        return (origWrite as (...args: unknown[]) => boolean)(chunk, encOrCb, maybeCb);
      }
      const buf = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(
            String(chunk ?? ''),
            typeof encOrCb === 'string' ? (encOrCb as BufferEncoding) : 'utf-8'
          );
      totalBytes += buf.length;
      if (totalBytes > MAX_COMPRESS_BYTES) {
        flushRaw();
        return origWrite(buf);
      }
      if (!chunks) chunks = [];
      chunks.push(buf);
      if (typeof encOrCb === 'function') (encOrCb as () => void)();
      else if (typeof maybeCb === 'function') (maybeCb as () => void)();
      return true;
    }) as typeof res.write;

    res.end = ((chunk?: unknown, encOrCb?: unknown, maybeCb?: unknown): Response => {
      const doneCb =
        typeof encOrCb === 'function'
          ? (encOrCb as () => void)
          : typeof maybeCb === 'function'
            ? (maybeCb as () => void)
            : undefined;

      if (passthrough) {
        return (origEnd as (...args: unknown[]) => Response)(chunk, encOrCb, maybeCb);
      }

      if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
        const finalBuf = Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(
              String(chunk),
              typeof encOrCb === 'string' ? (encOrCb as BufferEncoding) : 'utf-8'
            );
        totalBytes += finalBuf.length;
        if (!chunks) chunks = [];
        chunks.push(finalBuf);
      }

      if (!chunks || totalBytes < MIN_COMPRESS_BYTES || totalBytes > MAX_COMPRESS_BYTES || shouldSkipCompression()) {
        const raw = chunks && chunks.length > 0 ? Buffer.concat(chunks) : undefined;
        chunks = null;
        passthrough = true;
        return raw ? origEnd(raw, doneCb) : origEnd(doneCb);
      }

      const raw = Buffer.concat(chunks);
      chunks = null;
      passthrough = true;

      const onCompressed = (err: Error | null, compressed: Buffer) => {
        if (res.headersSent || res.destroyed) return;
        if (err || compressed.length >= raw.length) {
          origEnd(raw, doneCb);
          return;
        }
        res.append('Vary', 'Accept-Encoding');
        res.setHeader('Content-Encoding', encoding);
        res.setHeader('Content-Length', String(compressed.length));
        origEnd(compressed, doneCb);
      };

      if (encoding === 'br') {
        zlib.brotliCompress(
          raw,
          { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } },
          onCompressed
        );
      } else {
        zlib.gzip(raw, { level: 6 }, onCompressed);
      }
      return res;
    }) as typeof res.end;

    next();
  });

  app.use(express.json({ limit: '2mb' }));

  let redirectCache: { expiresAt: number; rules: Array<{ fromPath: string; toPath: string; statusCode: number }> } = {
    expiresAt: 0,
    rules: [],
  };

  async function getActiveRedirects() {
    const now = Date.now();
    if (redirectCache.expiresAt > now) {
      return redirectCache.rules;
    }
    const docs = await fetchPublicFirestoreCollection('redirects');
    const rules = docs
      .map((d) => ({
        fromPath: d.fields?.fromPath?.stringValue || '',
        toPath: d.fields?.toPath?.stringValue || '',
        statusCode:
          Number(
            (d.fields?.statusCode as { integerValue?: string; doubleValue?: number } | undefined)
              ?.integerValue ??
              (d.fields?.statusCode as { doubleValue?: number } | undefined)?.doubleValue ??
              301
          ) === 302
            ? 302
            : 301,
        active: d.fields?.active?.booleanValue ?? true,
      }))
      .filter((r) => r.active && r.fromPath && r.toPath);
    redirectCache = { expiresAt: now + 60_000, rules };
    return rules;
  }

  app.use(async (req: Request, res: Response, next) => {
    if (
      req.method !== 'GET' ||
      req.path.startsWith('/api/') ||
      req.path.startsWith('/uploads/') ||
      req.path.startsWith('/assets/') ||
      req.path.startsWith('/src/') ||
      req.path.startsWith('/@') ||
      req.path.startsWith('/node_modules/') ||
      req.path.startsWith('/__') ||
      req.path.startsWith('/admin') ||
      STATIC_EXT_RE.test(req.path) ||
      req.path === '/robots.txt' ||
      req.path === '/sitemap.xml' ||
      /^\/authors\/[^/]+\/rss\.xml$/i.test(req.path)
    ) {
      next();
      return;
    }
    try {
      const normalizedReqPath = req.path.replace(/\/+$/, '') || '/';
      const rules = await getActiveRedirects();
      const match = rules.find((r) => {
        const cleanFrom = r.fromPath.replace(/\/+$/, '') || '/';
        return cleanFrom === normalizedReqPath;
      });
      if (match) {
        const safeDest =
          match.toPath.startsWith('/') || /^https?:\/\//i.test(match.toPath) ? match.toPath : '/';
        res.redirect(match.statusCode, safeDest);
        return;
      }
    } catch {
      // Do not block request if Firestore redirect check fails
    }
    next();
  });

  const uploadStaticOptions = {
    setHeaders: (res: Response, filePath: string) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      if (filePath.toLowerCase().endsWith('.svg')) {
        res.setHeader(
          'Content-Security-Policy',
          "sandbox; default-src 'none'; style-src 'unsafe-inline'"
        );
      }
    },
  };
  app.use('/uploads', express.static(uploadsDir, uploadStaticOptions));
  const distUploadsDir = path.resolve(process.cwd(), 'dist', 'uploads');
  if (distUploadsDir !== uploadsDir) {
    app.use('/uploads', express.static(distUploadsDir, uploadStaticOptions));
  }

  app.post('/api/media/upload', (req: Request, res: Response) => {
    upload.single('file')(req, res, async (err) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed' });
        return;
      }

      const verifiedUser = await verifyFirebaseBearerToken(req);
      if (!verifiedUser) {
        res.status(401).json({ error: 'Authentication required to upload media.' });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'No image file provided.' });
        return;
      }

      const resolved = resolveUploadImageInfo(file.mimetype, file.originalname);
      if (!resolved) {
        res.status(400).json({ error: 'Unsupported file type.' });
        return;
      }

      let outputBuffer = file.buffer;
      if (resolved.ext === '.svg') {
        const sanitized = sanitizeSvgBuffer(file.buffer);
        if (!sanitized) {
          res.status(400).json({ error: 'Invalid SVG image file.' });
          return;
        }
        outputBuffer = sanitized;
      }

      const rawBase = path.basename(file.originalname, path.extname(file.originalname));
      const safeBase =
        rawBase
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 60) || 'image';

      const uniqueName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeBase}${resolved.ext}`;
      const targetPath = path.resolve(uploadsDir, uniqueName);
      if (!targetPath.startsWith(uploadsDir + path.sep)) {
        res.status(400).json({ error: 'Invalid file path.' });
        return;
      }

      fs.writeFileSync(targetPath, outputBuffer);
      res.status(201).json({
        filename: uniqueName,
        url: `/uploads/${uniqueName}`,
        mimeType: resolved.canonicalMime,
        sizeBytes: outputBuffer.length,
      });
    });
  });

  app.delete('/api/media/file', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const fileUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    if (!fileUrl.startsWith('/uploads/')) {
      res.json({ deleted: false });
      return;
    }

    const filename = path.basename(fileUrl);
    const targetPath = path.resolve(uploadsDir, filename);
    if (!targetPath.startsWith(uploadsDir + path.sep)) {
      res.status(400).json({ error: 'Invalid file path.' });
      return;
    }

    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
    if (distUploadsDir !== uploadsDir) {
      const distTargetPath = path.resolve(distUploadsDir, filename);
      if (distTargetPath.startsWith(distUploadsDir + path.sep) && fs.existsSync(distTargetPath)) {
        fs.unlinkSync(distTargetPath);
      }
    }
    res.json({ deleted: true });
  });

  app.post('/api/affiliate/check-health', async (req: Request, res: Response) => {
    const actor = await verifyAuthorizedEditorOrAdmin(req);
    if (!actor) {
      res.status(401).json({ error: 'Authorized editor or admin sign-in required.' });
      return;
    }

    if (!checkHealthRateLimit(actor.uid)) {
      res.status(429).json({ error: 'Too many link health checks in a short window. Please wait a minute.' });
      return;
    }

    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      res.json({ results: [] });
      return;
    }
    if (rawItems.length > AFFILIATE_HEALTH_MAX_URLS_PER_BATCH) {
      res.status(400).json({
        error: `Please check at most ${AFFILIATE_HEALTH_MAX_URLS_PER_BATCH} links per request.`,
      });
      return;
    }

    const items = rawItems
      .map((entry: unknown) => {
        if (!entry || typeof entry !== 'object') return null;
        const obj = entry as { id?: unknown; url?: unknown };
        const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 160) : '';
        const url = typeof obj.url === 'string' ? obj.url.trim().slice(0, 2048) : '';
        if (!id) return null;
        return { id, url };
      })
      .filter((x: { id: string; url: string } | null): x is { id: string; url: string } => Boolean(x));

    const results: ServerLinkHealthResult[] = new Array(items.length);
    let cursor = 0;

    const worker = async () => {
      while (cursor < items.length) {
        const idx = cursor;
        cursor += 1;
        const item = items[idx];
        results[idx] = await checkSingleAffiliateUrl(item.id, item.url);
      }
    };

    const workers = Array.from(
      { length: Math.min(AFFILIATE_HEALTH_CONCURRENCY, items.length) },
      () => worker()
    );
    await Promise.all(workers);

    res.json({ results });
  });

  app.post('/api/affiliate/quick-head-scan', async (req: Request, res: Response) => {
    const actor = await verifyAuthorizedEditorOrAdmin(req);
    if (!actor) {
      res.status(401).json({ error: 'Authorized editor or admin sign-in required.' });
      return;
    }

    if (!checkHealthRateLimit(actor.uid)) {
      res.status(429).json({ error: 'Too many diagnostic scans in a short window. Please wait a minute.' });
      return;
    }

    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      res.json({ results: [], elapsedMs: 0 });
      return;
    }
    if (rawItems.length > AFFILIATE_HEALTH_MAX_URLS_PER_BATCH) {
      res.status(400).json({
        error: `Please scan at most ${AFFILIATE_HEALTH_MAX_URLS_PER_BATCH} links per request.`,
      });
      return;
    }

    const items = rawItems
      .map((entry: unknown) => {
        if (!entry || typeof entry !== 'object') return null;
        const obj = entry as { id?: unknown; url?: unknown };
        const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 160) : '';
        const url = typeof obj.url === 'string' ? obj.url.trim().slice(0, 2048) : '';
        if (!id) return null;
        return { id, url };
      })
      .filter((x: { id: string; url: string } | null): x is { id: string; url: string } => Boolean(x));

    const scanStart = Date.now();
    const results: ServerHeadScanResult[] = new Array(items.length);
    let cursor = 0;

    const worker = async () => {
      while (cursor < items.length) {
        const idx = cursor;
        cursor += 1;
        const item = items[idx];
        results[idx] = await performQuickHeadCheck(item.id, item.url);
      }
    };

    const workers = Array.from(
      { length: Math.min(HEAD_SCAN_CONCURRENCY, items.length) },
      () => worker()
    );
    await Promise.all(workers);

    res.json({ results, elapsedMs: Date.now() - scanStart });
  });

  app.get('/api/affiliate/cron/status', async (req: Request, res: Response) => {
    const actor = await verifyAuthorizedEditorOrAdmin(req);
    if (!actor) {
      res.status(401).json({ error: 'Authorized editor or admin sign-in required.' });
      return;
    }
    res.json({ state: affiliateCronState, running: affiliateCronRunning });
  });

  app.post('/api/affiliate/cron/config', async (req: Request, res: Response) => {
    const actor = await verifyAuthorizedEditorOrAdmin(req);
    if (!actor) {
      res.status(401).json({ error: 'Authorized editor or admin sign-in required.' });
      return;
    }

    const enabled = Boolean(req.body?.enabled);
    const now = Date.now();
    const existingNext = affiliateCronState.nextRunAt
      ? new Date(affiliateCronState.nextRunAt).getTime()
      : 0;

    affiliateCronState = {
      ...affiliateCronState,
      enabled,
      intervalDays: WEEKLY_CRON_INTERVAL_DAYS,
      nextRunAt: enabled
        ? existingNext > now
          ? affiliateCronState.nextRunAt
          : new Date(now + WEEKLY_CRON_INTERVAL_MS).toISOString()
        : null,
      updatedBy: actor.email,
      updatedAt: new Date(now).toISOString(),
    };
    saveCronState(affiliateCronState);

    res.json({ state: affiliateCronState, running: affiliateCronRunning });
  });

  app.post('/api/affiliate/cron/run', async (req: Request, res: Response) => {
    const actor = await verifyAuthorizedEditorOrAdmin(req);
    if (!actor) {
      res.status(401).json({ error: 'Authorized editor or admin sign-in required.' });
      return;
    }

    if (!checkHealthRateLimit(actor.uid)) {
      res.status(429).json({ error: 'Too many scan requests in a short window. Please wait a minute.' });
      return;
    }

    if (affiliateCronRunning) {
      res.status(409).json({ error: 'A background URL scan is already running.' });
      return;
    }

    const state = await runAffiliateWeeklyCronJob();
    res.json({ state, running: affiliateCronRunning });
  });

  // Server-side Gemini client for AI SEO auto-fix suggestions
  let geminiClient: GoogleGenAI | null = null;
  function getGeminiClient(): GoogleGenAI | null {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) return null;
    if (!geminiClient) {
      geminiClient = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
    }
    return geminiClient;
  }

  const seoAiRateMap = new Map<string, number[]>();
  const SEO_AI_RATE_WINDOW_MS = 60_000;
  const SEO_AI_RATE_MAX_REQUESTS = 10;
  const SEO_AI_MAX_ITEMS_PER_BATCH = 20;

  function checkSeoAiRateLimit(uid: string): boolean {
    const now = Date.now();
    const history = (seoAiRateMap.get(uid) || []).filter((ts) => now - ts < SEO_AI_RATE_WINDOW_MS);
    if (history.length >= SEO_AI_RATE_MAX_REQUESTS) {
      seoAiRateMap.set(uid, history);
      return false;
    }
    history.push(now);
    seoAiRateMap.set(uid, history);
    return true;
  }

  function sanitizeSeoSuggestionText(raw: string, maxLen: number): string {
    return String(raw || '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^["'`]+|["'`]+$/g, '')
      .trim()
      .slice(0, maxLen);
  }

  app.post('/api/seo/auto-fix', async (req: Request, res: Response) => {
    const actor = await verifyAuthorizedEditorOrAdmin(req);
    if (!actor) {
      res.status(401).json({ error: 'Authorized editor or admin sign-in required.' });
      return;
    }

    if (!checkSeoAiRateLimit(actor.uid)) {
      res.status(429).json({
        error: 'Too many AI SEO fix requests in a short window. Please wait a minute and try again.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Please add or select a Gemini API key in Settings > Secrets.',
      });
      return;
    }

    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      res.json({ suggestions: [] });
      return;
    }
    if (rawItems.length > SEO_AI_MAX_ITEMS_PER_BATCH) {
      res.status(400).json({
        error: `Maximum ${SEO_AI_MAX_ITEMS_PER_BATCH} items per AI SEO auto-fix batch.`,
      });
      return;
    }

    interface ValidSeoFixItem {
      id: string;
      kind: 'meta_description' | 'alt_text';
      title: string;
      context: string;
      imageHint: string;
    }

    const validItems: ValidSeoFixItem[] = [];
    for (const item of rawItems) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const id = typeof rec.id === 'string' ? rec.id.trim().slice(0, 160) : '';
      const kind =
        rec.kind === 'meta_description' || rec.kind === 'alt_text' ? rec.kind : null;
      const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 240) : '';
      const context = typeof rec.context === 'string' ? rec.context.trim().slice(0, 900) : '';
      const imageHint =
        typeof rec.imageHint === 'string' ? rec.imageHint.trim().slice(0, 300) : '';
      if (!id || !kind) continue;
      validItems.push({ id, kind, title, context, imageHint });
    }

    if (validItems.length === 0) {
      res.status(400).json({ error: 'No valid SEO items provided.' });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are an editorial SEO specialist for SoftLifePicks (https://softlifepicks.com), a warm, calm, feminine lifestyle and home/beauty/fashion product review publication. ' +
          'Generate natural, helpful, click-worthy copy strictly grounded in the provided title and context (never invent fake specs, prices, or claims). ' +
          'For kind="meta_description": write 125-155 characters of engaging, plain prose summarizing the page value with no quotes or hashtags. ' +
          'For kind="alt_text": write a concise, accessible image description (55-120 characters) describing what the image likely shows based on the title, filename/URL hint, and surrounding context. Do not start with "Image of" or "Picture of". ' +
          'Return every requested item using its exact id.',
        input: JSON.stringify({ items: validItems }),
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              suggestions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    text: { type: 'string' },
                  },
                  required: ['id', 'text'],
                },
              },
            },
            required: ['suggestions'],
          },
        },
      });

      const rawJson = (interaction.output_text || '').trim();
      if (!rawJson) {
        res.status(502).json({ error: 'AI returned an empty response. Please try again.' });
        return;
      }

      const parsed = JSON.parse(rawJson) as {
        suggestions?: Array<{ id?: string; text?: string }>;
      };
      const kindById = new Map(validItems.map((i) => [i.id, i.kind]));
      const cleaned = (Array.isArray(parsed.suggestions) ? parsed.suggestions : [])
        .map((s) => {
          const id = typeof s?.id === 'string' ? s.id.trim() : '';
          const kind = kindById.get(id);
          if (!kind) return null;
          const maxLen = kind === 'meta_description' ? 165 : 150;
          const text = sanitizeSeoSuggestionText(typeof s?.text === 'string' ? s.text : '', maxLen);
          if (!text) return null;
          return { id, text };
        })
        .filter((x): x is { id: string; text: string } => Boolean(x));

      res.json({ suggestions: cleaned });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error:
            'AI rate limit or quota reached. Please wait a moment or check your API key billing in Settings > Secrets.',
        });
        return;
      }
      if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
        res.status(403).json({
          error:
            'Gemini API key was rejected. Please verify your API key in Settings > Secrets.',
        });
        return;
      }
      res.status(502).json({
        error: `AI SEO generation failed: ${msg.slice(0, 220)}`,
      });
    }
  });

  app.post('/api/seo/grade-content', async (req: Request, res: Response) => {
    const actor = await verifyAuthorizedEditorOrAdmin(req);
    if (!actor) {
      res.status(401).json({ error: 'Authorized editor or admin sign-in required.' });
      return;
    }

    if (!checkSeoAiRateLimit(actor.uid)) {
      res.status(429).json({
        error: 'Too many AI SEO requests in a short window. Please wait a minute and try again.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Please add or select a Gemini API key in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 260) : '';
    if (!title) {
      res.status(400).json({ error: 'Article title is required for SEO grading.' });
      return;
    }

    const payload = {
      title,
      seoTitle: typeof body.seoTitle === 'string' ? body.seoTitle.trim().slice(0, 260) : '',
      metaDescription:
        typeof body.metaDescription === 'string' ? body.metaDescription.trim().slice(0, 400) : '',
      focusKeywords:
        typeof body.focusKeywords === 'string' ? body.focusKeywords.trim().slice(0, 300) : '',
      categorySlug:
        typeof body.categorySlug === 'string' ? body.categorySlug.trim().slice(0, 120) : '',
      isReview: Boolean(body.isReview),
      featuredImageAlt:
        typeof body.featuredImageAlt === 'string'
          ? body.featuredImageAlt.trim().slice(0, 260)
          : '',
      wordCount: Math.max(0, Math.min(50000, Number(body.wordCount) || 0)),
      faqCount: Math.max(0, Math.min(100, Number(body.faqCount) || 0)),
      prosCount: Math.max(0, Math.min(100, Number(body.prosCount) || 0)),
      consCount: Math.max(0, Math.min(100, Number(body.consCount) || 0)),
      hasProductRating: Boolean(body.hasProductRating),
      contentExcerpt:
        typeof body.contentExcerpt === 'string' ? body.contentExcerpt.trim().slice(0, 6000) : '',
    };

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are a senior editorial SEO strategist auditing an article for SoftLifePicks (https://softlifepicks.com), a warm, calm, trustworthy beauty, fashion, and home decor review publication. ' +
          'Evaluate ONLY the provided content and metadata — never invent fake specs, prices, ratings, or facts. ' +
          'Return a realistic, constructive SEO grade breakdown across exactly these 6 categories: ' +
          '1) Search Intent & Keyword Alignment, ' +
          '2) Title & Meta Click-Through Appeal, ' +
          '3) Content Depth & E-E-A-T Trust, ' +
          '4) Readability & Scannable Structure, ' +
          '5) On-Page Signals (FAQs, Pros/Cons, Alt Text), ' +
          '6) Featured Snippet & Rich Result Readiness. ' +
          'Provide 2-4 specific strengths, 4-6 prioritized actionable improvement suggestions (concrete steps, not generic advice), 3-5 missing reader subtopics/questions, ' +
          'an improvedTitle (50-60 characters, compelling and natural), and an improvedMetaDescription (135-155 characters, no quotes or hashtags).',
        input: JSON.stringify(payload),
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              overallScore: { type: 'integer' },
              letterGrade: { type: 'string' },
              executiveSummary: { type: 'string' },
              categories: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    score: { type: 'integer' },
                    status: {
                      type: 'string',
                      enum: ['strong', 'good', 'needs_work', 'critical'],
                    },
                    finding: { type: 'string' },
                  },
                  required: ['name', 'score', 'status', 'finding'],
                },
              },
              strengths: {
                type: 'array',
                items: { type: 'string' },
              },
              suggestions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    priority: { type: 'string', enum: ['high', 'medium', 'low'] },
                    category: { type: 'string' },
                    title: { type: 'string' },
                    action: { type: 'string' },
                    impact: { type: 'string', enum: ['high', 'medium', 'low'] },
                  },
                  required: ['priority', 'category', 'title', 'action', 'impact'],
                },
              },
              missingTopics: {
                type: 'array',
                items: { type: 'string' },
              },
              improvedTitle: { type: 'string' },
              improvedMetaDescription: { type: 'string' },
            },
            required: [
              'overallScore',
              'letterGrade',
              'executiveSummary',
              'categories',
              'strengths',
              'suggestions',
              'missingTopics',
              'improvedTitle',
              'improvedMetaDescription',
            ],
          },
        },
      });

      const rawJson = (interaction.output_text || '').trim();
      if (!rawJson) {
        res.status(502).json({ error: 'AI returned an empty grading report. Please try again.' });
        return;
      }

      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const clampScore = (v: unknown) =>
        Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
      const normalizeLevel = (v: unknown): 'high' | 'medium' | 'low' =>
        v === 'high' || v === 'low' ? v : 'medium';
      const normalizeStatus = (
        v: unknown
      ): 'strong' | 'good' | 'needs_work' | 'critical' =>
        v === 'strong' || v === 'good' || v === 'needs_work' || v === 'critical'
          ? v
          : 'good';

      const grade = {
        overallScore: clampScore(parsed.overallScore),
        letterGrade: sanitizeSeoSuggestionText(String(parsed.letterGrade || 'B'), 3),
        executiveSummary: sanitizeSeoSuggestionText(
          String(parsed.executiveSummary || ''),
          420
        ),
        categories: (Array.isArray(parsed.categories) ? parsed.categories : [])
          .slice(0, 6)
          .map((c) => {
            const rec = (c || {}) as Record<string, unknown>;
            return {
              name: sanitizeSeoSuggestionText(String(rec.name || ''), 80),
              score: clampScore(rec.score),
              status: normalizeStatus(rec.status),
              finding: sanitizeSeoSuggestionText(String(rec.finding || ''), 280),
            };
          })
          .filter((c) => c.name),
        strengths: (Array.isArray(parsed.strengths) ? parsed.strengths : [])
          .slice(0, 5)
          .map((s) => sanitizeSeoSuggestionText(String(s || ''), 200))
          .filter(Boolean),
        suggestions: (Array.isArray(parsed.suggestions) ? parsed.suggestions : [])
          .slice(0, 8)
          .map((s) => {
            const rec = (s || {}) as Record<string, unknown>;
            return {
              priority: normalizeLevel(rec.priority),
              category: sanitizeSeoSuggestionText(String(rec.category || 'SEO'), 80),
              title: sanitizeSeoSuggestionText(String(rec.title || ''), 120),
              action: sanitizeSeoSuggestionText(String(rec.action || ''), 360),
              impact: normalizeLevel(rec.impact),
            };
          })
          .filter((s) => s.title && s.action),
        missingTopics: (Array.isArray(parsed.missingTopics) ? parsed.missingTopics : [])
          .slice(0, 6)
          .map((s) => sanitizeSeoSuggestionText(String(s || ''), 160))
          .filter(Boolean),
        improvedTitle: sanitizeSeoSuggestionText(String(parsed.improvedTitle || ''), 85),
        improvedMetaDescription: sanitizeSeoSuggestionText(
          String(parsed.improvedMetaDescription || ''),
          170
        ),
      };

      res.json({ grade });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error:
            'AI rate limit or quota reached. Please wait a moment or check your API key billing in Settings > Secrets.',
        });
        return;
      }
      if (
        msg.includes('403') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('API_KEY_INVALID')
      ) {
        res.status(403).json({
          error:
            'Gemini API key was rejected. Please verify your API key in Settings > Secrets.',
        });
        return;
      }
      res.status(502).json({
        error: `AI SEO content grading failed: ${msg.slice(0, 220)}`,
      });
    }
  });

  // =========================================================================
  // Weekly Automated SEO Email Summary Scheduler & Routes
  // =========================================================================
  interface SeoDigestTopWarning {
    title: string;
    issue: string;
    category: 'links' | 'meta' | 'alt';
  }

  interface SeoDigestSummary {
    grade: string;
    score: number;
    label: string;
    checkedArticles: number;
    brokenLinks: number;
    missingMetaDescriptions: number;
    missingAltCount: number;
    optimalDensityCount: number;
    topWarnings: SeoDigestTopWarning[];
    generatedAt: string;
  }

  interface SeoDigestState {
    enabled: boolean;
    recipientEmail: string;
    dayOfWeek: number; // 0 = Sun ... 6 = Sat
    hourUtc: number; // 0 ... 23
    onlyWhenWarnings: boolean;
    lastSentAt: string | null;
    nextRunAt: string | null;
    lastStatus: 'sent' | 'logged' | 'skipped' | 'error' | null;
    lastError: string | null;
    lastSummary: SeoDigestSummary | null;
    updatedBy: string | null;
    updatedAt: string | null;
  }

  function resolveSeoDigestStatePath(): string {
    const preferredDir = path.resolve(process.cwd(), '.data');
    try {
      if (!fs.existsSync(preferredDir)) {
        fs.mkdirSync(preferredDir, { recursive: true });
      }
      return path.resolve(preferredDir, 'seo-digest-state.json');
    } catch {
      const fallbackDir = path.resolve(os.tmpdir(), 'softlifepicks-seo-digest');
      fs.mkdirSync(fallbackDir, { recursive: true });
      return path.resolve(fallbackDir, 'seo-digest-state.json');
    }
  }

  const seoDigestStatePath = resolveSeoDigestStatePath();

  function computeNextWeeklyUtcRun(dayOfWeek: number, hourUtc: number, from = new Date()): string {
    const d = new Date(
      Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), hourUtc, 0, 0, 0)
    );
    const diffDays = (dayOfWeek - d.getUTCDay() + 7) % 7;
    d.setUTCDate(d.getUTCDate() + diffDays);
    if (d.getTime() <= from.getTime()) {
      d.setUTCDate(d.getUTCDate() + 7);
    }
    return d.toISOString();
  }

  const DEFAULT_SEO_DIGEST_STATE: SeoDigestState = {
    enabled: false,
    recipientEmail: 'team.monirretoucher@gmail.com',
    dayOfWeek: 1, // Monday
    hourUtc: 9, // 09:00 UTC
    onlyWhenWarnings: false,
    lastSentAt: null,
    nextRunAt: null,
    lastStatus: null,
    lastError: null,
    lastSummary: null,
    updatedBy: null,
    updatedAt: null,
  };

  function loadSeoDigestState(): SeoDigestState {
    try {
      if (!fs.existsSync(seoDigestStatePath)) {
        return { ...DEFAULT_SEO_DIGEST_STATE };
      }
      const raw = fs.readFileSync(seoDigestStatePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<SeoDigestState>;
      const dayOfWeek =
        typeof parsed.dayOfWeek === 'number' && parsed.dayOfWeek >= 0 && parsed.dayOfWeek <= 6
          ? Math.floor(parsed.dayOfWeek)
          : 1;
      const hourUtc =
        typeof parsed.hourUtc === 'number' && parsed.hourUtc >= 0 && parsed.hourUtc <= 23
          ? Math.floor(parsed.hourUtc)
          : 9;
      return {
        enabled: Boolean(parsed.enabled),
        recipientEmail:
          typeof parsed.recipientEmail === 'string' && parsed.recipientEmail.trim()
            ? parsed.recipientEmail.trim().slice(0, 200)
            : DEFAULT_SEO_DIGEST_STATE.recipientEmail,
        dayOfWeek,
        hourUtc,
        onlyWhenWarnings: Boolean(parsed.onlyWhenWarnings),
        lastSentAt: typeof parsed.lastSentAt === 'string' ? parsed.lastSentAt : null,
        nextRunAt: typeof parsed.nextRunAt === 'string' ? parsed.nextRunAt : null,
        lastStatus:
          parsed.lastStatus === 'sent' ||
          parsed.lastStatus === 'logged' ||
          parsed.lastStatus === 'skipped' ||
          parsed.lastStatus === 'error'
            ? parsed.lastStatus
            : null,
        lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
        lastSummary:
          parsed.lastSummary && typeof parsed.lastSummary === 'object' ? parsed.lastSummary : null,
        updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : null,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
      };
    } catch {
      return { ...DEFAULT_SEO_DIGEST_STATE };
    }
  }

  function saveSeoDigestState(state: SeoDigestState): void {
    try {
      const tmpPath = `${seoDigestStatePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(state), 'utf-8');
      fs.renameSync(tmpPath, seoDigestStatePath);
    } catch {
      // Keep in-memory state accurate even if disk write fails
    }
  }

  let seoDigestState: SeoDigestState = loadSeoDigestState();
  let seoDigestRunning = false;
  const seoDigestRateMap = new Map<string, number[]>();

  function checkSeoDigestRateLimit(uid: string): boolean {
    const now = Date.now();
    const history = (seoDigestRateMap.get(uid) || []).filter((ts) => now - ts < 60_000);
    if (history.length >= 10) {
      seoDigestRateMap.set(uid, history);
      return false;
    }
    history.push(now);
    seoDigestRateMap.set(uid, history);
    return true;
  }

  function escapeDigestHtml(raw: string): string {
    return String(raw || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isValidDigestEmail(email: string): boolean {
    const trimmed = email.trim();
    return trimmed.length >= 3 && trimmed.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
  }

  function normalizeDigestPath(rawPath: string): string {
    const noHash = (rawPath || '').split('#')[0] || '';
    const noQuery = noHash.split('?')[0] || '';
    if (!noQuery) return '/';
    const withSlash = noQuery.startsWith('/') ? noQuery : `/${noQuery}`;
    return (withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : '/').toLowerCase();
  }

  function scoreToServerSeoGrade(score: number): { grade: string; label: string } {
    if (score >= 97) return { grade: 'A+', label: 'Outstanding' };
    if (score >= 93) return { grade: 'A', label: 'Excellent' };
    if (score >= 90) return { grade: 'A-', label: 'Strong' };
    if (score >= 87) return { grade: 'B+', label: 'Very Good' };
    if (score >= 83) return { grade: 'B', label: 'Good' };
    if (score >= 80) return { grade: 'B-', label: 'Solid' };
    if (score >= 77) return { grade: 'C+', label: 'Fair' };
    if (score >= 73) return { grade: 'C', label: 'Average' };
    if (score >= 70) return { grade: 'C-', label: 'Needs Polish' };
    if (score >= 60) return { grade: 'D', label: 'Needs Work' };
    return { grade: 'F', label: 'Critical' };
  }

  async function computeServerSeoDigestSummary(): Promise<SeoDigestSummary> {
    const [articleDocs, categoryDocs, productDocs, authorDocs, globalDoc] = await Promise.all([
      fetchPublicFirestoreCollection('articles', true),
      fetchPublicFirestoreCollection('categories'),
      fetchPublicFirestoreCollection('products'),
      fetchPublicFirestoreCollection('publicAuthors'),
      fetchPublicFirestoreDoc('siteSettings', 'global'),
    ]);

    const validPaths = new Set<string>([
      '/',
      '/reviews',
      '/blog',
      '/authors',
      '/about',
      '/contact',
      '/search',
      '/affiliate-disclosure',
      '/privacy-policy',
      '/terms-and-conditions',
      '/sitemap.xml',
      '/robots.txt',
    ]);

    for (const doc of articleDocs) {
      const f = doc.fields || {};
      const slug = (f.slug?.stringValue || '').trim().toLowerCase();
      if (!slug) continue;
      validPaths.add(`/reviews/${slug}`);
      validPaths.add(`/blog/${slug}`);
      const cat = (f.categorySlug?.stringValue || '').trim().toLowerCase();
      if (cat) validPaths.add(`/${cat}/${slug}`);
    }

    for (const doc of categoryDocs) {
      const f = doc.fields || {};
      const slug = (f.slug?.stringValue || '').trim().toLowerCase();
      const parent = (f.parentSlug?.stringValue || '').trim().toLowerCase();
      if (!slug) continue;
      validPaths.add(parent ? `/${parent}/${slug}` : `/${slug}`);
    }

    for (const doc of authorDocs) {
      const f = doc.fields || {};
      const id = (f.id?.stringValue || '').trim().toLowerCase();
      const displayName = (f.displayName?.stringValue || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      if (id) validPaths.add(`/authors/${id}`);
      if (displayName) validPaths.add(`/authors/${displayName}`);
    }

    let metaDescChecked = 0;
    let missingMetaDescriptions = 0;
    let missingAltCount = 0;
    let brokenLinks = 0;
    let optimalDensityCount = 0;
    let densityPointTotal = 0;
    const topWarnings: SeoDigestTopWarning[] = [];

    const pushWarning = (w: SeoDigestTopWarning) => {
      if (topWarnings.length < 10) topWarnings.push(w);
    };

    const defDesc = (globalDoc?.fields?.seoDefaultDescription?.stringValue || '').trim();
    metaDescChecked += 1;
    if (!defDesc) {
      missingMetaDescriptions += 1;
      pushWarning({
        title: 'Global SEO Settings',
        issue: 'Default meta description is empty',
        category: 'meta',
      });
    }

    for (const doc of articleDocs) {
      const f = doc.fields || {};
      const title = (f.title?.stringValue || f.slug?.stringValue || 'Untitled').trim();
      const noIndex = Boolean(f.noIndex?.booleanValue);
      const effectiveDesc = (
        f.metaDescription?.stringValue ||
        f.shortDescription?.stringValue ||
        f.summary?.stringValue ||
        ''
      ).trim();

      if (!noIndex) {
        metaDescChecked += 1;
        if (!effectiveDesc) {
          missingMetaDescriptions += 1;
          pushWarning({
            title,
            issue: 'Missing meta description',
            category: 'meta',
          });
        }
      }

      const featuredImage = (f.featuredImage?.stringValue || '').trim();
      const rawFeaturedAlt = (f.featuredImageAlt?.stringValue || '').trim();
      const autoFeaturedAlt = (() => {
        if (!featuredImage) return '';
        const clean = featuredImage.split('?')[0].split('#')[0];
        const last = clean.split('/').filter(Boolean).pop() || '';
        let decoded = last;
        try {
          decoded = decodeURIComponent(last);
        } catch {
          decoded = last;
        }
        const stripped = decoded
          .replace(/\.[a-z0-9]{2,5}$/i, '')
          .replace(/^\d{10,}-[a-f0-9]{4,16}-/i, '')
          .replace(/^\d{10,}-/i, '')
          .replace(/[-_]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (
          !stripped ||
          stripped.length < 2 ||
          /^\d+$/.test(stripped) ||
          /^(image|img|photo|picture|pic|unnamed|untitled|download|screenshot|file)$/i.test(stripped)
        ) {
          return '';
        }
        return stripped;
      })();
      if (featuredImage && !(rawFeaturedAlt || autoFeaturedAlt)) {
        missingAltCount += 1;
        pushWarning({
          title,
          issue: 'Featured image missing alt text',
          category: 'alt',
        });
      }

      const contentHtml = f.content?.stringValue || '';
      if (contentHtml) {
        // Count inline images missing alt text
        const imgTags = contentHtml.match(/<img\b[^>]*>/gi) || [];
        let inlineMissing = 0;
        for (const tag of imgTags) {
          const hasSrc = /\bsrc\s*=\s*["'][^"']+["']/i.test(tag);
          if (!hasSrc) continue;
          const altMatch = tag.match(/\balt\s*=\s*["']([^"']*)["']/i);
          if (!altMatch || !altMatch[1].trim()) {
            inlineMissing += 1;
          }
        }
        if (inlineMissing > 0) {
          missingAltCount += inlineMissing;
          pushWarning({
            title,
            issue: `${inlineMissing} inline ${inlineMissing === 1 ? 'image lacks' : 'images lack'} alt text`,
            category: 'alt',
          });
        }

        // Check internal href targets
        const hrefRegex = /href\s*=\s*["']([^"']+)["']/gi;
        const seenBroken = new Set<string>();
        let m: RegExpExecArray | null = null;
        while ((m = hrefRegex.exec(contentHtml)) !== null) {
          const rawHref = (m[1] || '').trim();
          if (
            !rawHref ||
            rawHref.startsWith('#') ||
            rawHref.startsWith('mailto:') ||
            rawHref.startsWith('tel:') ||
            rawHref.startsWith('javascript:')
          ) {
            continue;
          }
          let internalPath: string | null = null;
          if (rawHref.startsWith('/') && !rawHref.startsWith('//')) {
            internalPath = normalizeDigestPath(rawHref);
          } else {
            try {
              const u = new URL(rawHref);
              if (u.hostname.toLowerCase().replace(/^www\./, '') === 'softlifepicks.com') {
                internalPath = normalizeDigestPath(u.pathname);
              }
            } catch {
              // Ignore malformed URLs
            }
          }
          if (!internalPath || internalPath.startsWith('/uploads/') || internalPath.startsWith('/assets/')) {
            continue;
          }
          if (!validPaths.has(internalPath) && !seenBroken.has(internalPath)) {
            seenBroken.add(internalPath);
            brokenLinks += 1;
            pushWarning({
              title,
              issue: `Broken internal link: ${internalPath}`,
              category: 'links',
            });
          }
        }
      }

      // Keyword density scoring
      const focusRaw = (f.focusKeywords?.stringValue || '').split(',')[0]?.trim().toLowerCase() || '';
      if (focusRaw) {
        const plain = `${title} ${contentHtml.replace(/<[^>]+>/g, ' ')} ${f.summary?.stringValue || ''}`
          .toLowerCase()
          .replace(/\s+/g, ' ');
        const words = plain.split(' ').filter(Boolean);
        const kwWords = focusRaw.split(/\s+/).filter(Boolean).length || 1;
        const escaped = focusRaw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const matches = plain.match(new RegExp(`\\b${escaped}\\b`, 'gi'));
        const occurrences = matches ? matches.length : 0;
        const density = ((occurrences * kwWords) / Math.max(1, words.length)) * 100;
        if (occurrences === 0) densityPointTotal += 20;
        else if (density < 0.5) densityPointTotal += 65;
        else if (density > 2.5) densityPointTotal += 45;
        else {
          densityPointTotal += 100;
          optimalDensityCount += 1;
        }
      } else {
        densityPointTotal += 80;
      }
    }

    for (const doc of productDocs) {
      const f = doc.fields || {};
      if ((f.image?.stringValue || '').trim() && !(f.imageAlt?.stringValue || '').trim()) {
        missingAltCount += 1;
      }
    }

    for (const doc of categoryDocs) {
      const f = doc.fields || {};
      if ((f.bannerImage?.stringValue || '').trim() && !(f.bannerAlt?.stringValue || '').trim()) {
        missingAltCount += 1;
      }
    }

    const linksScore = Math.max(0, Math.min(100, 100 - brokenLinks * 20));
    const metaDescScore =
      metaDescChecked > 0
        ? Math.max(
            0,
            Math.min(
              100,
              Math.round(((metaDescChecked - missingMetaDescriptions) / metaDescChecked) * 100)
            )
          )
        : 100;
    const keywordScore =
      articleDocs.length > 0 ? Math.round(densityPointTotal / articleDocs.length) : 100;
    const weightedScore = Math.round((linksScore * 40 + metaDescScore * 35 + keywordScore * 25) / 100);
    const { grade, label } = scoreToServerSeoGrade(weightedScore);

    // Put broken link warnings first
    topWarnings.sort((a, b) => {
      const rank = (c: 'links' | 'meta' | 'alt') => (c === 'links' ? 0 : c === 'meta' ? 1 : 2);
      return rank(a.category) - rank(b.category);
    });

    return {
      grade,
      score: weightedScore,
      label,
      checkedArticles: articleDocs.length,
      brokenLinks,
      missingMetaDescriptions,
      missingAltCount,
      optimalDensityCount,
      topWarnings,
      generatedAt: new Date().toISOString(),
    };
  }

  function isEmailProviderConfigured(): boolean {
    return Boolean((process.env.RESEND_API_KEY || '').trim());
  }

  async function sendSeoDigestEmailViaResend(
    recipient: string,
    summary: SeoDigestSummary
  ): Promise<void> {
    const apiKey = (process.env.RESEND_API_KEY || '').trim();
    const fromEmail =
      (process.env.SEO_DIGEST_FROM_EMAIL || '').trim() || 'SoftLifePicks SEO <seo@softlifepicks.com>';

    const warningsHtml =
      summary.topWarnings.length > 0
        ? `<ul style="margin:12px 0 0;padding-left:18px;color:#4a4643;font-size:13px;line-height:1.6;">${summary.topWarnings
            .map(
              (w) =>
                `<li><strong>${escapeDigestHtml(w.title)}</strong>: ${escapeDigestHtml(w.issue)}</li>`
            )
            .join('')}</ul>`
        : `<p style="margin:12px 0 0;color:#2D5F36;font-size:13px;">No broken links or missing meta description warnings detected this week.</p>`;

    const html = `<!doctype html><html><body style="font-family:Georgia,serif;background:#FAF7F4;margin:0;padding:24px;color:#34312F;">
      <div style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #EAE1D8;border-radius:16px;padding:28px;">
        <p style="font-family:Arial,sans-serif;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#8C715B;margin:0 0 8px;">SoftLifePicks · Weekly SEO Summary</p>
        <h1 style="font-size:26px;margin:0 0 16px;color:#34312F;">Grade ${escapeDigestHtml(summary.grade)} (${summary.score}/100) — ${escapeDigestHtml(summary.label)}</h1>
        <table style="width:100%;border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px;margin:16px 0;">
          <tr>
            <td style="padding:10px;background:#FAF7F4;border:1px solid #EAE1D8;"><strong>Broken Links</strong><br>${summary.brokenLinks}</td>
            <td style="padding:10px;background:#FAF7F4;border:1px solid #EAE1D8;"><strong>Missing Meta</strong><br>${summary.missingMetaDescriptions}</td>
            <td style="padding:10px;background:#FAF7F4;border:1px solid #EAE1D8;"><strong>Missing Alt Text</strong><br>${summary.missingAltCount}</td>
            <td style="padding:10px;background:#FAF7F4;border:1px solid #EAE1D8;"><strong>Articles Checked</strong><br>${summary.checkedArticles}</td>
          </tr>
        </table>
        <h2 style="font-size:16px;margin:20px 0 6px;color:#34312F;">Top Warnings</h2>
        <div style="font-family:Arial,sans-serif;">${warningsHtml}</div>
        <p style="font-family:Arial,sans-serif;font-size:12px;color:#7B736C;margin:24px 0 0;">Review and fix items anytime inside your SoftLifePicks Admin Dashboard &rarr; SEO Settings.</p>
      </div>
    </body></html>`;

    const textLines = [
      `SoftLifePicks Weekly SEO Summary`,
      `Overall Grade: ${summary.grade} (${summary.score}/100) - ${summary.label}`,
      `Articles Checked: ${summary.checkedArticles}`,
      `Broken Internal Links: ${summary.brokenLinks}`,
      `Missing Meta Descriptions: ${summary.missingMetaDescriptions}`,
      `Missing Alt Text: ${summary.missingAltCount}`,
      '',
      ...(summary.topWarnings.length > 0
        ? ['Top Warnings:', ...summary.topWarnings.map((w) => `- ${w.title}: ${w.issue}`)]
        : ['No broken links or missing meta warnings detected.']),
    ];

    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [recipient],
        subject: `SoftLifePicks Weekly SEO Grade: ${summary.grade} (${summary.score}/100) · ${summary.brokenLinks} Broken Links`,
        html,
        text: textLines.join('\n'),
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`Email delivery failed (HTTP ${resp.status}): ${errText.slice(0, 180)}`);
    }
  }

  async function runSeoDigestJob(options?: { forceSend?: boolean }): Promise<SeoDigestState> {
    if (seoDigestRunning) return seoDigestState;
    seoDigestRunning = true;

    try {
      const summary = await computeServerSeoDigestSummary();
      const hasWarnings =
        summary.brokenLinks > 0 || summary.missingMetaDescriptions > 0 || summary.missingAltCount > 0;
      const shouldSkip = !options?.forceSend && seoDigestState.onlyWhenWarnings && !hasWarnings;

      let status: SeoDigestState['lastStatus'] = 'logged';
      let errorMsg: string | null = null;

      if (shouldSkip) {
        status = 'skipped';
      } else if (isEmailProviderConfigured()) {
        await sendSeoDigestEmailViaResend(seoDigestState.recipientEmail, summary);
        status = 'sent';
      } else {
        status = 'logged';
      }

      const now = new Date();
      seoDigestState = {
        ...seoDigestState,
        lastSentAt: now.toISOString(),
        nextRunAt: seoDigestState.enabled
          ? computeNextWeeklyUtcRun(seoDigestState.dayOfWeek, seoDigestState.hourUtc, now)
          : null,
        lastStatus: status,
        lastError: errorMsg,
        lastSummary: summary,
      };
      saveSeoDigestState(seoDigestState);
    } catch (err) {
      seoDigestState = {
        ...seoDigestState,
        lastStatus: 'error',
        lastError: err instanceof Error ? err.message : 'Unable to generate or send SEO summary.',
        nextRunAt: seoDigestState.enabled
          ? new Date(Date.now() + 60 * 60 * 1000).toISOString()
          : null,
      };
      saveSeoDigestState(seoDigestState);
    } finally {
      seoDigestRunning = false;
    }

    return seoDigestState;
  }

  function startSeoDigestWeeklyScheduler(): void {
    const tick = () => {
      if (!seoDigestState.enabled || seoDigestRunning) return;
      const nextTs = seoDigestState.nextRunAt ? new Date(seoDigestState.nextRunAt).getTime() : 0;
      if (!nextTs || Number.isNaN(nextTs) || Date.now() >= nextTs) {
        void runSeoDigestJob();
      }
    };
    setTimeout(tick, 45_000).unref?.();
    setInterval(tick, WEEKLY_CRON_POLL_MS).unref?.();
  }

  app.get('/api/seo/alerts/email-status', async (req: Request, res: Response) => {
    const actor = await verifyAuthorizedEditorOrAdmin(req);
    if (!actor) {
      res.status(401).json({ error: 'Authorized editor or admin sign-in required.' });
      return;
    }
    res.json({
      emailProviderConfigured: isEmailProviderConfigured(),
    });
  });

  app.post('/api/seo/alerts/send-email', async (req: Request, res: Response) => {
    const actor = await verifyAuthorizedEditorOrAdmin(req);
    if (!actor) {
      res.status(401).json({ error: 'Authorized editor or admin sign-in required.' });
      return;
    }

    const recipient = typeof req.body?.recipient === 'string' ? req.body.recipient.trim() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) || recipient.length > 200) {
      res.status(400).json({ error: 'A valid recipient email address is required.' });
      return;
    }

    const rawAlerts = Array.isArray(req.body?.alerts) ? req.body.alerts : [];
    const safeAlerts = rawAlerts
      .filter((a: unknown): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
      .slice(0, 20)
      .map((a: Record<string, unknown>) => ({
        severity: a.severity === 'critical' ? 'critical' : 'warning',
        title: String(a.title || 'SEO Drop Alert').slice(0, 200),
        message: String(a.message || '').slice(0, 600),
        deltaLabel: String(a.deltaLabel || '').slice(0, 60),
        articleTitle: typeof a.articleTitle === 'string' ? a.articleTitle.slice(0, 240) : '',
      }));

    if (safeAlerts.length === 0) {
      res.status(400).json({ error: 'At least one drop alert is required to send an email.' });
      return;
    }

    if (!isEmailProviderConfigured()) {
      res.status(503).json({
        error:
          'Email delivery is not configured yet. Add RESEND_API_KEY in Settings > Secrets to enable automated alert emails. In-dashboard alerts remain active.',
      });
      return;
    }

    const apiKey = (process.env.RESEND_API_KEY || '').trim();
    const fromEmail =
      (process.env.SEO_DIGEST_FROM_EMAIL || '').trim() || 'SoftLifePicks SEO <seo@softlifepicks.com>';
    const criticalCount = safeAlerts.filter((a: { severity: string }) => a.severity === 'critical').length;

    const listHtml = safeAlerts
      .map((a: { severity: string; title: string; message: string; deltaLabel: string; articleTitle: string }) => {
        const badgeColor = a.severity === 'critical' ? '#9E3535' : '#6B4F1D';
        const badgeBg = a.severity === 'critical' ? '#FDF2F2' : '#FFFBF2';
        return `<li style="margin:0 0 12px;padding:12px;background:#FAF7F4;border:1px solid #EAE1D8;border-radius:10px;list-style:none;">
          <div style="font-family:Arial,sans-serif;font-size:11px;font-weight:700;text-transform:uppercase;color:${badgeColor};display:inline-block;padding:2px 8px;background:${badgeBg};border-radius:4px;margin-bottom:6px;">${escapeDigestHtml(a.severity)}</div>
          <div style="font-family:Arial,sans-serif;font-size:14px;font-weight:700;color:#34312F;">${escapeDigestHtml(a.title)}${a.deltaLabel ? ` <span style="color:${badgeColor};">(${escapeDigestHtml(a.deltaLabel)})</span>` : ''}</div>
          ${a.articleTitle ? `<div style="font-family:Arial,sans-serif;font-size:12px;color:#6B645E;margin-top:2px;">Article: ${escapeDigestHtml(a.articleTitle)}</div>` : ''}
          <div style="font-family:Arial,sans-serif;font-size:13px;color:#4a4643;margin-top:4px;line-height:1.5;">${escapeDigestHtml(a.message)}</div>
        </li>`;
      })
      .join('');

    const html = `<!doctype html><html><body style="font-family:Georgia,serif;background:#FAF7F4;margin:0;padding:24px;color:#34312F;">
      <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #EAE1D8;border-radius:16px;padding:28px;">
        <p style="font-family:Arial,sans-serif;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#8C715B;margin:0 0 8px;">SoftLifePicks · Ranking &amp; Traffic Alert</p>
        <h1 style="font-size:24px;margin:0 0 8px;color:#34312F;">${safeAlerts.length} SEO Drop Alert${safeAlerts.length === 1 ? '' : 's'} Detected</h1>
        <p style="font-family:Arial,sans-serif;font-size:13px;color:#6B645E;margin:0 0 18px;">${criticalCount > 0 ? `${criticalCount} critical alert(s) require attention. ` : ''}Review affected articles inside Admin &rarr; SEO Command Center.</p>
        <ul style="margin:0;padding:0;">${listHtml}</ul>
      </div>
    </body></html>`;

    const textLines = [
      `SoftLifePicks SEO Drop Alerts (${safeAlerts.length})`,
      '',
      ...safeAlerts.map(
        (a: { severity: string; title: string; deltaLabel: string; articleTitle: string; message: string }) =>
          `[${a.severity.toUpperCase()}] ${a.title} ${a.deltaLabel ? `(${a.deltaLabel})` : ''}${a.articleTitle ? ` - ${a.articleTitle}` : ''}\n${a.message}`
      ),
    ];

    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [recipient],
          subject: `SoftLifePicks SEO Alert: ${safeAlerts.length} Ranking/Traffic Drop${safeAlerts.length === 1 ? '' : 's'} Detected`,
          html,
          text: textLines.join('\n'),
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        res.status(502).json({
          error: `Email delivery failed (HTTP ${resp.status}): ${errText.slice(0, 180)}`,
        });
        return;
      }

      res.json({
        ok: true,
        sentAt: new Date().toISOString(),
        alertCount: safeAlerts.length,
        recipient,
      });
    } catch (err) {
      res.status(502).json({
        error: `Unable to send alert email: ${err instanceof Error ? err.message : 'network error'}`,
      });
    }
  });

  app.get('/api/seo/digest/status', async (req: Request, res: Response) => {
    const actor = await verifyAuthorizedEditorOrAdmin(req);
    if (!actor) {
      res.status(401).json({ error: 'Authorized editor or admin sign-in required.' });
      return;
    }
    res.json({
      state: seoDigestState,
      running: seoDigestRunning,
      emailProviderConfigured: isEmailProviderConfigured(),
    });
  });

  app.post('/api/seo/digest/config', async (req: Request, res: Response) => {
    const actor = await verifyAuthorizedEditorOrAdmin(req);
    if (!actor) {
      res.status(401).json({ error: 'Authorized editor or admin sign-in required.' });
      return;
    }
    if (!checkSeoDigestRateLimit(actor.uid)) {
      res.status(429).json({ error: 'Too many schedule updates. Please wait a minute.' });
      return;
    }

    const enabled = Boolean(req.body?.enabled);
    const recipientEmail =
      typeof req.body?.recipientEmail === 'string' ? req.body.recipientEmail.trim() : '';
    if (!isValidDigestEmail(recipientEmail)) {
      res.status(400).json({ error: 'Please enter a valid recipient email address.' });
      return;
    }
    const dayOfWeek = Math.floor(Number(req.body?.dayOfWeek));
    if (!Number.isFinite(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
      res.status(400).json({ error: 'Day of week must be between 0 (Sunday) and 6 (Saturday).' });
      return;
    }
    const hourUtc = Math.floor(Number(req.body?.hourUtc));
    if (!Number.isFinite(hourUtc) || hourUtc < 0 || hourUtc > 23) {
      res.status(400).json({ error: 'Hour (UTC) must be between 0 and 23.' });
      return;
    }
    const onlyWhenWarnings = Boolean(req.body?.onlyWhenWarnings);

    seoDigestState = {
      ...seoDigestState,
      enabled,
      recipientEmail,
      dayOfWeek,
      hourUtc,
      onlyWhenWarnings,
      nextRunAt: enabled ? computeNextWeeklyUtcRun(dayOfWeek, hourUtc) : null,
      updatedBy: actor.email,
      updatedAt: new Date().toISOString(),
    };
    saveSeoDigestState(seoDigestState);

    res.json({
      state: seoDigestState,
      running: seoDigestRunning,
      emailProviderConfigured: isEmailProviderConfigured(),
    });
  });

  app.post('/api/seo/digest/send-now', async (req: Request, res: Response) => {
    const actor = await verifyAuthorizedEditorOrAdmin(req);
    if (!actor) {
      res.status(401).json({ error: 'Authorized editor or admin sign-in required.' });
      return;
    }
    if (!checkSeoDigestRateLimit(actor.uid)) {
      res.status(429).json({ error: 'Too many summary requests. Please wait a minute.' });
      return;
    }
    if (seoDigestRunning) {
      res.status(409).json({ error: 'An SEO summary job is already running.' });
      return;
    }

    const state = await runSeoDigestJob({ forceSend: true });
    res.json({
      state,
      running: seoDigestRunning,
      emailProviderConfigured: isEmailProviderConfigured(),
    });
  });

  let seoDataCache: {
    expiresAt: number;
    articles: FirestoreDocument[];
    categories: FirestoreDocument[];
    products: FirestoreDocument[];
    authors: FirestoreDocument[];
    globalDoc: FirestoreDocument | null;
    homeDoc: FirestoreDocument | null;
  } | null = null;

  async function getCachedSeoSnapshot() {
    const now = Date.now();
    if (seoDataCache && seoDataCache.expiresAt > now) {
      return seoDataCache;
    }
    const [articles, categories, products, authors, globalDoc, homeDoc] = await Promise.all([
      fetchPublicFirestoreCollection('articles', true),
      fetchPublicFirestoreCollection('categories'),
      fetchPublicFirestoreCollection('products'),
      fetchPublicFirestoreCollection('publicAuthors'),
      fetchPublicFirestoreDoc('siteSettings', 'global'),
      fetchPublicFirestoreDoc('siteSettings', 'homepage'),
    ]);
    seoDataCache = {
      expiresAt: now + 60_000,
      articles,
      categories,
      products,
      authors,
      globalDoc,
      homeDoc,
    };
    return seoDataCache;
  }

  app.use((req: Request, res: Response, next) => {
    const cleanReqPath = (req.path || '/').replace(/\/+$/, '') || '/';
    if (cleanReqPath === '/affiliate-disclosure') {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    next();
  });

  app.get('/robots.txt', async (req: Request, res: Response) => {
    const baseUrl = getBaseUrl(req);
    const snapshot = await getCachedSeoSnapshot();
    const allowIndexing =
      snapshot.globalDoc?.fields?.data?.mapValue?.fields?.robotsAllowIndexing?.booleanValue ?? true;

    const lines = allowIndexing
      ? [
          'User-agent: *',
          'Allow: /',
          'Disallow: /admin',
          'Disallow: /admin/',
          'Disallow: /api/',
          'Disallow: /search',
          'Disallow: /affiliate-disclosure',
          'Disallow: /affiliate-disclosure/',
          '',
          `Sitemap: ${baseUrl}/sitemap.xml`,
        ]
      : ['User-agent: *', 'Disallow: /'];

    res
      .setHeader('Cache-Control', 'public, max-age=300')
      .setHeader('X-Content-Type-Options', 'nosniff')
      .type('text/plain')
      .send(lines.join('\n') + '\n');
  });

  app.get('/sitemap.xml', async (req: Request, res: Response) => {
    const baseUrl = getBaseUrl(req);
    const staticPaths: Array<{ path: string; priority: string; changefreq: string }> = [
      { path: '/', priority: '1.0', changefreq: 'daily' },
      { path: '/reviews', priority: '0.9', changefreq: 'daily' },
      { path: '/blog', priority: '0.9', changefreq: 'daily' },
      { path: '/authors', priority: '0.7', changefreq: 'weekly' },
      { path: '/about', priority: '0.6', changefreq: 'monthly' },
      { path: '/contact', priority: '0.6', changefreq: 'monthly' },
      { path: '/privacy-policy', priority: '0.3', changefreq: 'yearly' },
      { path: '/terms-and-conditions', priority: '0.3', changefreq: 'yearly' },
    ];

    const { articles, categories, products, authors } = await getCachedSeoSnapshot();

    const seenLocs = new Set<string>();
    const urls: Array<{
      loc: string;
      lastmod?: string;
      changefreq: string;
      priority: string;
      imageUrl?: string;
      imageTitle?: string;
    }> = [];
    const pushUrl = (
      loc: string,
      priority: string,
      changefreq: string,
      lastmod?: string,
      imageUrl?: string,
      imageTitle?: string
    ) => {
      if (loc.replace(/\/+$/, '').toLowerCase().endsWith('/affiliate-disclosure')) return;
      if (seenLocs.has(loc)) return;
      seenLocs.add(loc);
      urls.push({ loc, priority, changefreq, lastmod, imageUrl, imageTitle });
    };

    for (const s of staticPaths) {
      pushUrl(`${baseUrl}${s.path}`, s.priority, s.changefreq);
    }

    const activeCategoryKeys = new Set<string>();
    const activeSubcategoryKeys = new Set<string>();
    const usedAuthorSlugs = new Set<string>();

    for (const art of articles) {
      const status = art.fields?.status?.stringValue;
      const slug = art.fields?.slug?.stringValue;
      const categorySlug = art.fields?.categorySlug?.stringValue;
      const subcategorySlug = art.fields?.subcategorySlug?.stringValue;
      const noIndex = art.fields?.noIndex?.booleanValue;
      const title = art.fields?.title?.stringValue || '';
      const rawImg = art.fields?.ogImage?.stringValue || art.fields?.featuredImage?.stringValue || '';
      const imageUrl = toSafeAbsoluteUrl(rawImg, baseUrl);
      if (status === 'published' && slug && !noIndex) {
        if (categorySlug) activeCategoryKeys.add(categorySlug);
        if (categorySlug && subcategorySlug) {
          activeSubcategoryKeys.add(`${categorySlug}/${subcategorySlug}`);
        }
        const articlePath =
          categorySlug && subcategorySlug
            ? `/${categorySlug}/${subcategorySlug}/${slug}`
            : `/reviews/${slug}`;
        const rawMod = art.updateTime?.slice(0, 10) || art.fields?.publishedAt?.stringValue?.slice(0, 10);
        pushUrl(`${baseUrl}${articlePath}`, '0.9', 'weekly', rawMod, imageUrl || undefined, title || undefined);
      }
    }

    for (const prod of products) {
      const categorySlug = prod.fields?.categorySlug?.stringValue;
      const subcategorySlug = prod.fields?.subcategorySlug?.stringValue;
      if (categorySlug) activeCategoryKeys.add(categorySlug);
      if (categorySlug && subcategorySlug) {
        activeSubcategoryKeys.add(`${categorySlug}/${subcategorySlug}`);
      }
    }

    // Only include populated categories/subcategories so empty thin pages are omitted from sitemap
    for (const cat of categories) {
      const slug = cat.fields?.slug?.stringValue;
      const parentSlug = cat.fields?.parentSlug?.stringValue;
      const rawBanner = cat.fields?.bannerImage?.stringValue || '';
      const bannerUrl = toSafeAbsoluteUrl(rawBanner, baseUrl);
      if (!slug) continue;
      if (!parentSlug && activeCategoryKeys.has(slug)) {
        pushUrl(
          `${baseUrl}/${slug}`,
          '0.8',
          'weekly',
          cat.updateTime?.slice(0, 10),
          bannerUrl || undefined,
          cat.fields?.name?.stringValue || undefined
        );
      } else if (parentSlug && activeSubcategoryKeys.has(`${parentSlug}/${slug}`)) {
        pushUrl(
          `${baseUrl}/${parentSlug}/${slug}`,
          '0.7',
          'weekly',
          cat.updateTime?.slice(0, 10),
          bannerUrl || undefined,
          cat.fields?.name?.stringValue || undefined
        );
      }
    }

    // Include author profile pages in sitemap
    for (const author of authors) {
      const displayName = (author.fields?.displayName?.stringValue || '').trim();
      const id = author.fields?.id?.stringValue || (author.name ? path.basename(author.name) : '');
      if (!displayName) continue;
      const baseSlug = slugifyServer(displayName) || slugifyServer(id) || 'author';
      const authorSlug = ensureUniqueServerSlug(baseSlug, usedAuthorSlugs);
      pushUrl(
        `${baseUrl}/authors/${encodeURIComponent(authorSlug)}`,
        '0.6',
        'weekly',
        author.updateTime?.slice(0, 10)
      );
    }

    const xmlItems = urls
      .map((u) => {
        const imgBlock = u.imageUrl
          ? `\n    <image:image>\n      <image:loc>${escapeXml(u.imageUrl)}</image:loc>${
              u.imageTitle ? `\n      <image:title>${escapeXml(u.imageTitle)}</image:title>` : ''
            }\n    </image:image>`
          : '';
        return `  <url>\n    <loc>${escapeXml(u.loc)}</loc>${
          u.lastmod ? `\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>` : ''
        }\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>${imgBlock}\n  </url>`;
      })
      .join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${xmlItems}\n</urlset>`;
    res
      .setHeader('Cache-Control', 'public, max-age=300')
      .setHeader('X-Content-Type-Options', 'nosniff')
      .type('application/xml')
      .send(xml);
  });

  app.post('/api/seo/sitemap/regenerate', async (req: Request, res: Response) => {
    const actor = await verifyAuthorizedEditorOrAdmin(req);
    if (!actor) {
      res.status(401).json({ error: 'Authorized editor or admin sign-in required.' });
      return;
    }

    try {
      // Clear cached SEO snapshot so fresh Firestore docs are fetched immediately
      seoDataCache = null;
      const baseUrl = getBaseUrl(req);
      const { articles, categories, products, authors } = await getCachedSeoSnapshot();

      const staticPaths: Array<{ path: string; priority: string; changefreq: string }> = [
        { path: '/', priority: '1.0', changefreq: 'daily' },
        { path: '/reviews', priority: '0.9', changefreq: 'daily' },
        { path: '/blog', priority: '0.9', changefreq: 'daily' },
        { path: '/authors', priority: '0.7', changefreq: 'weekly' },
        { path: '/about', priority: '0.6', changefreq: 'monthly' },
        { path: '/contact', priority: '0.6', changefreq: 'monthly' },
        { path: '/privacy-policy', priority: '0.3', changefreq: 'yearly' },
        { path: '/terms-and-conditions', priority: '0.3', changefreq: 'yearly' },
      ];

      const seenLocs = new Set<string>();
      const urls: Array<{
        loc: string;
        lastmod?: string;
        changefreq: string;
        priority: string;
        imageUrl?: string;
        imageTitle?: string;
      }> = [];
      const pushUrl = (
        loc: string,
        priority: string,
        changefreq: string,
        lastmod?: string,
        imageUrl?: string,
        imageTitle?: string
      ) => {
        if (loc.replace(/\/+$/, '').toLowerCase().endsWith('/affiliate-disclosure')) return;
        if (seenLocs.has(loc)) return;
        seenLocs.add(loc);
        urls.push({ loc, priority, changefreq, lastmod, imageUrl, imageTitle });
      };

      for (const s of staticPaths) pushUrl(`${baseUrl}${s.path}`, s.priority, s.changefreq);

      const activeCategoryKeys = new Set<string>();
      const activeSubcategoryKeys = new Set<string>();
      const usedAuthorSlugs = new Set<string>();

      for (const art of articles) {
        const status = art.fields?.status?.stringValue;
        const slug = art.fields?.slug?.stringValue;
        const categorySlug = art.fields?.categorySlug?.stringValue;
        const subcategorySlug = art.fields?.subcategorySlug?.stringValue;
        const noIndex = art.fields?.noIndex?.booleanValue;
        const title = art.fields?.title?.stringValue || '';
        const rawImg = art.fields?.ogImage?.stringValue || art.fields?.featuredImage?.stringValue || '';
        const imageUrl = toSafeAbsoluteUrl(rawImg, baseUrl);
        if (status === 'published' && slug && !noIndex) {
          if (categorySlug) activeCategoryKeys.add(categorySlug);
          if (categorySlug && subcategorySlug) {
            activeSubcategoryKeys.add(`${categorySlug}/${subcategorySlug}`);
          }
          const articlePath =
            categorySlug && subcategorySlug
              ? `/${categorySlug}/${subcategorySlug}/${slug}`
              : `/reviews/${slug}`;
          const rawMod =
            art.updateTime?.slice(0, 10) || art.fields?.publishedAt?.stringValue?.slice(0, 10);
          pushUrl(
            `${baseUrl}${articlePath}`,
            '0.9',
            'weekly',
            rawMod,
            imageUrl || undefined,
            title || undefined
          );
        }
      }

      for (const prod of products) {
        const categorySlug = prod.fields?.categorySlug?.stringValue;
        const subcategorySlug = prod.fields?.subcategorySlug?.stringValue;
        if (categorySlug) activeCategoryKeys.add(categorySlug);
        if (categorySlug && subcategorySlug) {
          activeSubcategoryKeys.add(`${categorySlug}/${subcategorySlug}`);
        }
      }

      for (const cat of categories) {
        const slug = cat.fields?.slug?.stringValue;
        const parentSlug = cat.fields?.parentSlug?.stringValue;
        const rawBanner = cat.fields?.bannerImage?.stringValue || '';
        const bannerUrl = toSafeAbsoluteUrl(rawBanner, baseUrl);
        if (!slug) continue;
        if (!parentSlug && activeCategoryKeys.has(slug)) {
          pushUrl(
            `${baseUrl}/${slug}`,
            '0.8',
            'weekly',
            cat.updateTime?.slice(0, 10),
            bannerUrl || undefined,
            cat.fields?.name?.stringValue || undefined
          );
        } else if (parentSlug && activeSubcategoryKeys.has(`${parentSlug}/${slug}`)) {
          pushUrl(
            `${baseUrl}/${parentSlug}/${slug}`,
            '0.7',
            'weekly',
            cat.updateTime?.slice(0, 10),
            bannerUrl || undefined,
            cat.fields?.name?.stringValue || undefined
          );
        }
      }

      for (const author of authors) {
        const displayName = (author.fields?.displayName?.stringValue || '').trim();
        const id =
          author.fields?.id?.stringValue || (author.name ? path.basename(author.name) : '');
        if (!displayName) continue;
        const baseSlug = slugifyServer(displayName) || slugifyServer(id) || 'author';
        const authorSlug = ensureUniqueServerSlug(baseSlug, usedAuthorSlugs);
        pushUrl(
          `${baseUrl}/authors/${encodeURIComponent(authorSlug)}`,
          '0.6',
          'weekly',
          author.updateTime?.slice(0, 10)
        );
      }

      const xmlItems = urls
        .map((u) => {
          const imgBlock = u.imageUrl
            ? `\n    <image:image>\n      <image:loc>${escapeXml(u.imageUrl)}</image:loc>${
                u.imageTitle ? `\n      <image:title>${escapeXml(u.imageTitle)}</image:title>` : ''
              }\n    </image:image>`
            : '';
          return `  <url>\n    <loc>${escapeXml(u.loc)}</loc>${
            u.lastmod ? `\n    <lastmod>${escapeXml(u.lastmod)}</lastmod>` : ''
          }\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>${imgBlock}\n  </url>`;
        })
        .join('\n');

      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${xmlItems}\n</urlset>\n`;

      let savedToDisk = false;
      try {
        const publicSitemapPath = path.join(process.cwd(), 'public', 'sitemap.xml');
        fs.mkdirSync(path.dirname(publicSitemapPath), { recursive: true });
        fs.writeFileSync(publicSitemapPath, xml, 'utf-8');
        const distDir = path.join(process.cwd(), 'dist');
        if (fs.existsSync(distDir)) {
          fs.writeFileSync(path.join(distDir, 'sitemap.xml'), xml, 'utf-8');
        }
        savedToDisk = true;
      } catch {
        savedToDisk = false;
      }

      res.json({
        ok: true,
        urlCount: urls.length,
        savedToDisk,
        generatedAt: new Date().toISOString(),
        sitemapUrl: `${baseUrl}/sitemap.xml`,
      });
    } catch (err) {
      res.status(500).json({
        error: `Unable to regenerate sitemap: ${err instanceof Error ? err.message : 'unknown error'}`,
      });
    }
  });

  app.post('/api/seo/sitemap/submit-indexnow', async (req: Request, res: Response) => {
    const actor = await verifyAuthorizedEditorOrAdmin(req);
    if (!actor) {
      res.status(401).json({ error: 'Authorized editor or admin sign-in required.' });
      return;
    }

    const indexNowKey = (process.env.INDEXNOW_KEY || '').trim();
    if (!indexNowKey) {
      res.status(503).json({
        error:
          'INDEXNOW_KEY is not configured on the server yet. Add INDEXNOW_KEY in Settings > Secrets and host /<key>.txt to enable automatic IndexNow pushes, or submit directly via Google Search Console / Bing Webmaster Tools below.',
      });
      return;
    }

    const baseUrl = getBaseUrl(req);
    const host = new URL(baseUrl).hostname;
    const rawUrls = Array.isArray(req.body?.urls) ? req.body.urls : [];
    const safeUrls = rawUrls
      .filter((u: unknown): u is string => typeof u === 'string' && u.startsWith(baseUrl))
      .slice(0, 100);

    if (safeUrls.length === 0) {
      res.status(400).json({ error: 'No valid site URLs provided for IndexNow submission.' });
      return;
    }

    try {
      const resp = await fetch('https://api.indexnow.org/indexnow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          host,
          key: indexNowKey,
          keyLocation: `${baseUrl}/${indexNowKey}.txt`,
          urlList: safeUrls,
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (!resp.ok && resp.status !== 202) {
        res.status(502).json({
          error: `IndexNow returned HTTP ${resp.status}. Verify your key file is reachable at ${baseUrl}/${indexNowKey}.txt.`,
        });
        return;
      }

      res.json({
        ok: true,
        submittedCount: safeUrls.length,
        status: resp.status,
        submittedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.status(502).json({
        error: `IndexNow submission failed: ${err instanceof Error ? err.message : 'network error'}`,
      });
    }
  });

  app.post('/api/seo/content-audit/check-links', async (req: Request, res: Response) => {
    const actor = await verifyAuthorizedEditorOrAdmin(req);
    if (!actor) {
      res.status(401).json({ error: 'Authorized editor or admin sign-in required.' });
      return;
    }

    const rawUrls = Array.isArray(req.body?.urls) ? req.body.urls : [];
    const uniqueUrls: string[] = Array.from(
      new Set(
        rawUrls
          .filter((u: unknown): u is string => typeof u === 'string' && u.trim().length > 0 && u.length <= 2000)
          .map((u: string) => u.trim())
      )
    ).slice(0, 40) as string[];

    if (uniqueUrls.length === 0) {
      res.status(400).json({ error: 'Provide at least one external URL to verify.' });
      return;
    }

    type LinkCheckOutcome = {
      url: string;
      status: 'ok' | 'broken' | 'bot-blocked' | 'blocked';
      httpStatus: number | null;
      detail: string;
      finalUrl?: string;
    };

    const probeOneUrl = async (inputUrl: string): Promise<LinkCheckOutcome> => {
      const checkSafe = await assertSafePublicUrl(inputUrl);
      if ('error' in checkSafe) {
        return {
          url: inputUrl,
          status: 'blocked',
          httpStatus: null,
          detail: checkSafe.error,
        };
      }

      let currentUrl = checkSafe.url.toString();
      const maxRedirects = 3;

      const doRequest = async (target: string, method: 'HEAD' | 'GET') => {
        return fetch(target, {
          method,
          redirect: 'manual',
          headers: {
            'User-Agent': 'SoftLifePicks-ContentAudit/1.0 (+https://softlifepicks.com)',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          },
          signal: AbortSignal.timeout(6000),
        });
      };

      try {
        for (let hop = 0; hop <= maxRedirects; hop += 1) {
          let resp: globalThis.Response;
          try {
            resp = await doRequest(currentUrl, 'HEAD');
            if ([400, 403, 405, 501].includes(resp.status)) {
              resp = await doRequest(currentUrl, 'GET');
            }
          } catch {
            resp = await doRequest(currentUrl, 'GET');
          }

          if (resp.status >= 300 && resp.status < 400) {
            const loc = resp.headers.get('location');
            if (!loc) {
              return {
                url: inputUrl,
                status: 'ok',
                httpStatus: resp.status,
                detail: `Redirect (${resp.status})`,
                finalUrl: currentUrl,
              };
            }
            const nextUrl = new URL(loc, currentUrl).toString();
            const safeNext = await assertSafePublicUrl(nextUrl);
            if ('error' in safeNext) {
              return {
                url: inputUrl,
                status: 'blocked',
                httpStatus: resp.status,
                detail: `Redirect blocked: ${safeNext.error}`,
              };
            }
            currentUrl = safeNext.url.toString();
            continue;
          }

          if (resp.status >= 200 && resp.status < 300) {
            return {
              url: inputUrl,
              status: 'ok',
              httpStatus: resp.status,
              detail: `HTTP ${resp.status} OK`,
              finalUrl: currentUrl !== inputUrl ? currentUrl : undefined,
            };
          }

          if (resp.status === 403 || resp.status === 429 || resp.status === 999 || resp.status === 503) {
            return {
              url: inputUrl,
              status: 'bot-blocked',
              httpStatus: resp.status,
              detail: `HTTP ${resp.status} (site may block automated checks — verify manually)`,
            };
          }

          return {
            url: inputUrl,
            status: 'broken',
            httpStatus: resp.status,
            detail: `HTTP ${resp.status} ${resp.statusText || 'Error'}`.trim(),
          };
        }

        return {
          url: inputUrl,
          status: 'broken',
          httpStatus: null,
          detail: 'Too many redirects',
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Connection failed';
        const isTimeout = /timeout|abort/i.test(msg);
        return {
          url: inputUrl,
          status: 'broken',
          httpStatus: null,
          detail: isTimeout ? 'Timed out after 6s' : `Unreachable: ${msg.slice(0, 90)}`,
        };
      }
    };

    const results: LinkCheckOutcome[] = [];
    const concurrency = 5;
    for (let i = 0; i < uniqueUrls.length; i += concurrency) {
      const slice = uniqueUrls.slice(i, i + concurrency);
      const batchOut = await Promise.all(slice.map((u) => probeOneUrl(u)));
      results.push(...batchOut);
    }

    res.json({
      checkedAt: new Date().toISOString(),
      results,
    });
  });

  app.get('/authors/:authorSlug/rss.xml', async (req: Request, res: Response) => {
    const rawParam = typeof req.params.authorSlug === 'string' ? req.params.authorSlug.trim() : '';
    if (!rawParam || rawParam.length > 160 || !/^[a-zA-Z0-9_-]+$/.test(rawParam)) {
      res.status(400).type('text/plain').send('Invalid author feed identifier.');
      return;
    }

    const baseUrl = getBaseUrl(req);
    const [globalDoc, authorDocs, articleDocs] = await Promise.all([
      fetchPublicFirestoreDoc('siteSettings', 'global'),
      fetchPublicFirestoreCollection('publicAuthors'),
      fetchPublicFirestoreCollection('articles', true),
    ]);

    const brandName =
      globalDoc?.fields?.data?.mapValue?.fields?.brandName?.stringValue?.trim() || 'SoftLifePicks';

    interface ServerAuthorEntry {
      id: string;
      slug: string;
      displayName: string;
      bio: string;
      avatarUrl: string;
      articles: FirestoreDocument[];
    }

    const usedSlugs = new Set<string>();
    const byId = new Map<string, ServerAuthorEntry>();
    const byNameLower = new Map<string, ServerAuthorEntry>();

    for (const doc of authorDocs) {
      const f = doc.fields || {};
      const id = f.id?.stringValue || (doc.name ? path.basename(doc.name) : '');
      const displayName = (f.displayName?.stringValue || '').trim();
      if (!displayName) continue;
      const baseSlug = slugifyServer(displayName) || slugifyServer(id) || 'editorial-team';
      const slug = ensureUniqueServerSlug(baseSlug, usedSlugs);
      const entry: ServerAuthorEntry = {
        id,
        slug,
        displayName,
        bio:
          (f.bio?.stringValue || '').trim() ||
          'Testing everyday beauty, wardrobe, and serene home essentials with a calm, practical editorial eye.',
        avatarUrl: toSafeAbsoluteUrl(f.avatarUrl?.stringValue, baseUrl),
        articles: [],
      };
      if (id) byId.set(id, entry);
      byNameLower.set(displayName.toLowerCase(), entry);
    }

    for (const art of articleDocs) {
      const f = art.fields || {};
      if (f.status?.stringValue !== 'published') continue;
      const cleanId = (f.authorId?.stringValue || '').trim();
      const cleanName = (f.authorName?.stringValue || '').trim();
      let target: ServerAuthorEntry | undefined;

      if (cleanId && byId.has(cleanId)) {
        target = byId.get(cleanId);
      } else if (cleanName && byNameLower.has(cleanName.toLowerCase())) {
        target = byNameLower.get(cleanName.toLowerCase());
      } else if (cleanName) {
        const syntheticId = cleanId || `name:${cleanName.toLowerCase()}`;
        const baseSlug = slugifyServer(cleanName) || slugifyServer(cleanId) || 'editorial-team';
        const slug = ensureUniqueServerSlug(baseSlug, usedSlugs);
        target = {
          id: syntheticId,
          slug,
          displayName: cleanName,
          bio:
            (f.authorBio?.stringValue || '').trim() ||
            'Testing everyday beauty, wardrobe, and serene home essentials with a calm, practical editorial eye.',
          avatarUrl: toSafeAbsoluteUrl(f.authorAvatar?.stringValue, baseUrl),
          articles: [],
        };
        byId.set(syntheticId, target);
        byNameLower.set(cleanName.toLowerCase(), target);
      }

      if (!target) continue;
      target.articles.push(art);
    }

    const allAuthors = Array.from(new Set(byId.values()));
    const lowerParam = rawParam.toLowerCase();
    const normalizedParam = slugifyServer(rawParam);
    const author =
      allAuthors.find((a) => a.slug.toLowerCase() === lowerParam) ||
      allAuthors.find((a) => a.id.toLowerCase() === lowerParam) ||
      allAuthors.find((a) => slugifyServer(a.displayName) === normalizedParam);

    if (!author) {
      res.status(404).type('text/plain').send('Author RSS feed not found.');
      return;
    }

    const sortedArticles = [...author.articles]
      .sort((a, b) => {
        const aDate = a.fields?.publishedAt?.stringValue || a.updateTime || '';
        const bDate = b.fields?.publishedAt?.stringValue || b.updateTime || '';
        return bDate.localeCompare(aDate);
      })
      .slice(0, 50);

    const profileUrl = `${baseUrl}/authors/${encodeURIComponent(author.slug)}`;
    const selfFeedUrl = `${baseUrl}/authors/${encodeURIComponent(author.slug)}/rss.xml`;
    const channelBuildDate =
      sortedArticles.length > 0
        ? formatRssDate(
            sortedArticles[0].fields?.publishedAt?.stringValue,
            sortedArticles[0].updateTime
          )
        : new Date().toUTCString();

    const itemsXml = sortedArticles
      .map((art) => {
        const f = art.fields || {};
        const slug = (f.slug?.stringValue || '').trim();
        if (!slug) return '';
        const title = (f.title?.stringValue || 'Untitled Post').trim();
        const categorySlug = (f.categorySlug?.stringValue || '').trim();
        const subcategorySlug = (f.subcategorySlug?.stringValue || '').trim();
        const articlePath =
          categorySlug && subcategorySlug
            ? `/${encodeURIComponent(categorySlug)}/${encodeURIComponent(subcategorySlug)}/${encodeURIComponent(slug)}`
            : `/reviews/${encodeURIComponent(slug)}`;
        const link = `${baseUrl}${articlePath}`;
        const rawSummary =
          (f.shortDescription?.stringValue || '').trim() ||
          (f.summary?.stringValue || '').trim() ||
          title;
        const pubDate = formatRssDate(f.publishedAt?.stringValue, art.updateTime);
        const categoryLabel = categorySlug
          ? categorySlug.replace(/-/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
          : '';

        return [
          '    <item>',
          `      <title>${escapeXml(title)}</title>`,
          `      <link>${escapeXml(link)}</link>`,
          `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
          `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
          `      <dc:creator>${escapeXml(author.displayName)}</dc:creator>`,
          categoryLabel ? `      <category>${escapeXml(categoryLabel)}</category>` : '',
          `      <description>${escapeXml(rawSummary)}</description>`,
          '    </item>',
        ]
          .filter(Boolean)
          .join('\n');
      })
      .filter(Boolean)
      .join('\n');

    const channelImageXml = author.avatarUrl
      ? [
          '    <image>',
          `      <url>${escapeXml(author.avatarUrl)}</url>`,
          `      <title>${escapeXml(`${author.displayName} – ${brandName}`)}</title>`,
          `      <link>${escapeXml(profileUrl)}</link>`,
          '    </image>',
        ].join('\n')
      : '';

    const rssXml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">',
      '  <channel>',
      `    <title>${escapeXml(`${author.displayName} – ${brandName}`)}</title>`,
      `    <link>${escapeXml(profileUrl)}</link>`,
      `    <description>${escapeXml(`Latest blog posts and product reviews by ${author.displayName} on ${brandName}. ${author.bio}`)}</description>`,
      '    <language>en-us</language>',
      `    <lastBuildDate>${escapeXml(channelBuildDate)}</lastBuildDate>`,
      `    <atom:link href="${escapeXml(selfFeedUrl)}" rel="self" type="application/rss+xml" />`,
      channelImageXml,
      itemsXml,
      '  </channel>',
      '</rss>',
    ]
      .filter(Boolean)
      .join('\n');

    res
      .setHeader('Content-Type', 'application/rss+xml; charset=utf-8')
      .setHeader('Cache-Control', 'public, max-age=300')
      .setHeader('X-Content-Type-Options', 'nosniff')
      .send(rssXml);
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndexPath = path.resolve(distDir, 'index.html');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.NODE_ENV !== 'development' &&
      process.env.npm_lifecycle_event !== 'dev' &&
      fs.existsSync(distIndexPath));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '1y',
        immutable: true,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes(`${path.sep}assets${path.sep}images${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=86400');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (/\.(?:png|ico|jpg|jpeg|webp|avif|woff2?)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          }
          res.setHeader('X-Content-Type-Options', 'nosniff');
        },
      })
    );

    app.use(async (req: Request, res: Response, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      if (!fs.existsSync(distIndexPath)) {
        res.status(503).send('Application build not found.');
        return;
      }

      try {
        const htmlTemplate = fs.readFileSync(distIndexPath, 'utf-8');
        const baseUrl = getBaseUrl(req);
        const cleanPath = req.path.length > 1 ? req.path.replace(/\/+$/, '') : '/';

        if (cleanPath.startsWith('/admin') || cleanPath === '/search') {
          const robotsHtml = htmlTemplate
            .replace(
              /<meta\s+name="robots"[^>]*>/i,
              '<meta name="robots" content="noindex, nofollow" />'
            )
            .replace(
              /<!--canonical-placeholder-->|<link\s+rel="canonical"[^>]*>/i,
              `<link rel="canonical" href="${escapeHtmlAttr(`${baseUrl}${cleanPath}`)}" />`
            );
          res.setHeader('Cache-Control', 'no-cache').type('text/html').send(robotsHtml);
          return;
        }

        const snapshot = await getCachedSeoSnapshot();
        const gf = snapshot.globalDoc?.fields?.data?.mapValue?.fields;
        const hf = snapshot.homeDoc?.fields?.data?.mapValue?.fields;
        const brandName = gf?.brandName?.stringValue?.trim() || 'SoftLifePicks';
        const defaultTitle =
          gf?.seoDefaultTitle?.stringValue?.trim() ||
          `${brandName} – Soft, Simple Picks for a Beautiful Life`;
        const defaultDesc =
          gf?.seoDefaultDescription?.stringValue?.trim() ||
          'Discover thoughtfully selected beauty, fashion, and home decor product reviews to make everyday living a little more beautiful.';
        const defaultImg = toSafeAbsoluteUrl(
          gf?.seoOgImage?.stringValue || hf?.heroImage?.stringValue,
          baseUrl
        );
        const allowIndexing = gf?.robotsAllowIndexing?.booleanValue ?? true;

        let title = defaultTitle;
        let description = defaultDesc;
        let ogImage = defaultImg;
        let ogType: 'website' | 'article' | 'profile' = 'website';
        let canonical = `${baseUrl}${cleanPath}`;
        let noIndex = !allowIndexing;
        let profileMetaTags: string[] = [];
        let ssrJsonLd: Record<string, unknown> | null = null;

        const segments = cleanPath.split('/').filter(Boolean);
        if (cleanPath === '/blog') {
          title = `Editorial Blog – ${brandName}`;
          description =
            'Long-form reviews, curated beauty routines, timeless wardrobe notes, and calm home guides tested by our editorial team.';
        } else if (cleanPath === '/reviews') {
          title = `Product Reviews – ${brandName}`;
          description =
            'Browse all thoughtfully tested beauty, fashion, and home decor product reviews from SoftLifePicks.';
        } else if (cleanPath === '/about') {
          title = `About Us – ${brandName}`;
          description =
            'Learn how SoftLifePicks tests, curates, and reviews beauty, fashion, and home essentials for calmer everyday living.';
        } else if (cleanPath === '/contact') {
          title = `Contact – ${brandName}`;
          description =
            'Get in touch with the SoftLifePicks editorial team for product review requests, press inquiries, and reader notes.';
        } else if (cleanPath === '/authors') {
          title = `Authors & Contributors – ${brandName}`;
          description = `Meet the writers, editors, and everyday testers behind ${brandName}'s beauty, fashion, and home decor stories and product reviews.`;
        } else if (cleanPath === '/affiliate-disclosure') {
          title = `Affiliate Disclosure – ${brandName}`;
          description =
            'Read how SoftLifePicks participates in the Amazon Associates Program and maintains editorial independence.';
          noIndex = true;
        } else if (cleanPath === '/privacy-policy') {
          title = `Privacy Policy – ${brandName}`;
        } else if (cleanPath === '/terms-and-conditions') {
          title = `Terms & Conditions – ${brandName}`;
        } else if (segments[0] === 'authors' && segments[1] && segments.length === 2) {
          const targetAuthorSlug = decodeURIComponent(segments[1]).toLowerCase();
          const matchedAuthor = snapshot.authors.find((a) => {
            const dn = (a.fields?.displayName?.stringValue || '').trim();
            const id = a.fields?.id?.stringValue || (a.name ? path.basename(a.name) : '');
            const slug = slugifyServer(dn) || slugifyServer(id);
            return slug === targetAuthorSlug || id.toLowerCase() === targetAuthorSlug;
          });
          if (matchedAuthor) {
            const auf = matchedAuthor.fields || {};
            const authorId = (auf.id?.stringValue || (matchedAuthor.name ? path.basename(matchedAuthor.name) : '')).trim();
            const authorName = (auf.displayName?.stringValue || 'Author').trim();
            const authorSlug = slugifyServer(authorName) || slugifyServer(authorId) || targetAuthorSlug;
            const roleLabel = (auf.roleLabel?.stringValue || 'Editorial Contributor').trim();
            const bio =
              (auf.bio?.stringValue || '').trim() ||
              `Testing everyday beauty, wardrobe, and serene home essentials with a calm, practical editorial eye.`;
            const location = (auf.location?.stringValue || '').trim();
            const expertise = (auf.expertise?.stringValue || '').trim();
            const avatarUrl = toSafeAbsoluteUrl(auf.avatarUrl?.stringValue, baseUrl);
            const coverUrl = toSafeAbsoluteUrl(auf.coverImageUrl?.stringValue, baseUrl);
            const sameAs = Array.from(
              new Set(
                [
                  toSafeAbsoluteUrl(auf.websiteUrl?.stringValue, baseUrl),
                  toSafeAbsoluteUrl(auf.socialInstagram?.stringValue, baseUrl),
                  toSafeAbsoluteUrl(auf.socialPinterest?.stringValue, baseUrl),
                  toSafeAbsoluteUrl(auf.socialLinkedin?.stringValue, baseUrl),
                ].filter(Boolean)
              )
            );
            const brandSocials = [
              toSafeAbsoluteUrl(gf?.socialInstagram?.stringValue, baseUrl),
              toSafeAbsoluteUrl(gf?.socialPinterest?.stringValue, baseUrl),
              toSafeAbsoluteUrl(gf?.socialTiktok?.stringValue, baseUrl),
              toSafeAbsoluteUrl(gf?.socialYoutube?.stringValue, baseUrl),
            ].filter(Boolean);
            const publisherLogoUrl = toSafeAbsoluteUrl(gf?.logoUrl?.stringValue, baseUrl);

            const nameParts = authorName.split(/\s+/).filter(Boolean);
            const firstName = nameParts[0];
            const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : undefined;

            const authorArticles = snapshot.articles
              .filter((art) => {
                if (art.fields?.status?.stringValue !== 'published' || !art.fields?.slug?.stringValue) {
                  return false;
                }
                const artAuthorId = (art.fields?.authorId?.stringValue || '').trim();
                const artAuthorName = (art.fields?.authorName?.stringValue || '').trim().toLowerCase();
                return (
                  (authorId && artAuthorId === authorId) ||
                  artAuthorName === authorName.toLowerCase()
                );
              })
              .sort((a, b) => {
                const aDate = a.fields?.publishedAt?.stringValue || a.updateTime || '';
                const bDate = b.fields?.publishedAt?.stringValue || b.updateTime || '';
                return bDate.localeCompare(aDate);
              });

            const topicSeen = new Set<string>();
            const knowsAbout: string[] = [];
            const pushTopic = (raw: string) => {
              const clean = raw.trim().replace(/\s+/g, ' ');
              if (!clean) return;
              const k = clean.toLowerCase();
              if (topicSeen.has(k)) return;
              topicSeen.add(k);
              knowsAbout.push(clean);
            };
            if (expertise) expertise.split(/[,;|•]+/).forEach(pushTopic);
            authorArticles.forEach((art) => {
              const catSlug = art.fields?.categorySlug?.stringValue || '';
              if (catSlug) {
                pushTopic(catSlug.replace(/-/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()));
              }
            });

            const canonicalAuthor = `${baseUrl}/authors/${encodeURIComponent(authorSlug)}`;
            canonical = canonicalAuthor;
            title = `${authorName} – ${roleLabel} | ${brandName}`;
            description = bio.replace(/\s+/g, ' ').trim().slice(0, 160);
            ogImage = avatarUrl || coverUrl || defaultImg;
            ogType = 'profile';
            profileMetaTags = [
              ...(firstName
                ? [`<meta property="profile:first_name" content="${escapeHtmlAttr(firstName)}" />`]
                : []),
              ...(lastName
                ? [`<meta property="profile:last_name" content="${escapeHtmlAttr(lastName)}" />`]
                : []),
              `<meta property="profile:username" content="${escapeHtmlAttr(authorSlug)}" />`,
            ];

            const organizationId = `${baseUrl}/#organization`;
            const websiteId = `${baseUrl}/#website`;
            const personId = `${canonicalAuthor}#person`;
            const breadcrumbId = `${canonicalAuthor}#breadcrumb`;
            const articlesListId = `${canonicalAuthor}#articles`;
            const latestMod =
              authorArticles[0]?.fields?.publishedAt?.stringValue ||
              authorArticles[0]?.updateTime ||
              matchedAuthor.updateTime;

            const personNode: Record<string, unknown> = {
              '@type': 'Person',
              '@id': personId,
              identifier: authorSlug,
              name: authorName,
              url: canonicalAuthor,
              mainEntityOfPage: { '@id': canonicalAuthor },
              jobTitle: roleLabel,
              description: bio,
              worksFor: { '@id': organizationId },
              affiliation: { '@id': organizationId },
              publishingPrinciples: `${baseUrl}/about`,
              ...(firstName ? { givenName: firstName } : {}),
              ...(lastName ? { familyName: lastName } : {}),
              ...(avatarUrl
                ? {
                    image: {
                      '@type': 'ImageObject',
                      url: avatarUrl,
                      caption: `${authorName} – ${roleLabel}`,
                    },
                  }
                : {}),
              ...(location ? { homeLocation: { '@type': 'Place', name: location } } : {}),
              ...(knowsAbout.length > 0 ? { knowsAbout } : {}),
              ...(sameAs.length > 0 ? { sameAs } : {}),
            };

            const portfolio = authorArticles.slice(0, 12);
            ssrJsonLd = {
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': 'Organization',
                  '@id': organizationId,
                  name: brandName,
                  url: baseUrl,
                  publishingPrinciples: `${baseUrl}/about`,
                  ...(publisherLogoUrl
                    ? { logo: { '@type': 'ImageObject', url: publisherLogoUrl } }
                    : {}),
                  ...(gf?.contactEmail?.stringValue
                    ? { email: gf.contactEmail.stringValue }
                    : {}),
                  ...(brandSocials.length > 0 ? { sameAs: brandSocials } : {}),
                },
                {
                  '@type': 'WebSite',
                  '@id': websiteId,
                  name: brandName,
                  url: baseUrl,
                  publisher: { '@id': organizationId },
                },
                personNode,
                {
                  '@type': 'ProfilePage',
                  '@id': canonicalAuthor,
                  url: canonicalAuthor,
                  name: title,
                  description,
                  inLanguage: 'en-US',
                  isPartOf: { '@id': websiteId },
                  breadcrumb: { '@id': breadcrumbId },
                  mainEntity: { '@id': personId },
                  relatedLink: `${baseUrl}/authors/${encodeURIComponent(authorSlug)}/rss.xml`,
                  ...(latestMod ? { dateModified: latestMod } : {}),
                  ...(ogImage
                    ? {
                        primaryImageOfPage: {
                          '@type': 'ImageObject',
                          url: ogImage,
                          caption: authorName,
                        },
                      }
                    : {}),
                  ...(portfolio.length > 0 ? { hasPart: { '@id': articlesListId } } : {}),
                },
                ...(portfolio.length > 0
                  ? [
                      {
                        '@type': 'ItemList',
                        '@id': articlesListId,
                        name: `Published Stories & Reviews by ${authorName}`,
                        numberOfItems: authorArticles.length,
                        itemListElement: portfolio.map((art, idx) => {
                          const af = art.fields || {};
                          const aSlug = af.slug?.stringValue || '';
                          const cat = af.categorySlug?.stringValue || '';
                          const sub = af.subcategorySlug?.stringValue || '';
                          const aPath =
                            cat && sub
                              ? `/${encodeURIComponent(cat)}/${encodeURIComponent(sub)}/${encodeURIComponent(aSlug)}`
                              : `/reviews/${encodeURIComponent(aSlug)}`;
                          const aImg = toSafeAbsoluteUrl(
                            af.ogImage?.stringValue || af.featuredImage?.stringValue,
                            baseUrl
                          );
                          const isRev = Boolean(
                            af.productId?.stringValue ||
                              af.productName?.stringValue ||
                              af.amazonUrl?.stringValue
                          );
                          return {
                            '@type': 'ListItem',
                            position: idx + 1,
                            item: {
                              '@type': isRev ? 'Review' : 'BlogPosting',
                              headline: af.title?.stringValue || 'Article',
                              name: af.title?.stringValue || 'Article',
                              url: `${baseUrl}${aPath}`,
                              ...(af.shortDescription?.stringValue
                                ? { description: af.shortDescription.stringValue }
                                : {}),
                              ...(aImg ? { image: aImg } : {}),
                              ...(af.publishedAt?.stringValue
                                ? { datePublished: af.publishedAt.stringValue }
                                : {}),
                              author: { '@id': personId },
                              publisher: { '@id': organizationId },
                            },
                          };
                        }),
                      },
                    ]
                  : []),
                {
                  '@type': 'BreadcrumbList',
                  '@id': breadcrumbId,
                  itemListElement: [
                    { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
                    { '@type': 'ListItem', position: 2, name: 'Authors', item: `${baseUrl}/authors` },
                    { '@type': 'ListItem', position: 3, name: authorName, item: canonicalAuthor },
                  ],
                },
              ],
            };
          }
        } else if (
          (segments[0] === 'reviews' && segments[1]) ||
          segments.length === 3
        ) {
          const matchedArt = snapshot.articles.find((a) => {
            if (a.fields?.status?.stringValue !== 'published') return false;
            if (segments[0] === 'reviews' && segments[1]) {
              return a.fields?.slug?.stringValue === segments[1];
            }
            return (
              a.fields?.slug?.stringValue === segments[2] &&
              a.fields?.categorySlug?.stringValue === segments[0]
            );
          });
          if (matchedArt) {
            const af = matchedArt.fields || {};
            const artTitle = (af.title?.stringValue || 'Article').trim();
            const artShortDesc = (af.shortDescription?.stringValue || '').trim();
            const artMetaDesc = (af.metaDescription?.stringValue || artShortDesc || defaultDesc).trim();
            const artCatSlug = (af.categorySlug?.stringValue || '').trim();
            const artSubSlug = (af.subcategorySlug?.stringValue || '').trim();
            const artProductName = (af.productName?.stringValue || '').trim();
            const artIsReview = Boolean(
              af.productId?.stringValue || artProductName || af.amazonUrl?.stringValue
            );
            const artCatName = artCatSlug
              ? artCatSlug.replace(/-/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
              : 'Lifestyle';
            const artSubName = artSubSlug
              ? artSubSlug.replace(/-/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
              : '';
            const artRating = Number(
              af.productRating?.doubleValue ?? af.productRating?.integerValue ?? 0
            );
            const artWhoShouldBuy = (af.whoShouldBuy?.stringValue || '').trim();
            const artVerdict = (af.finalVerdict?.stringValue || '').trim();
            const artPubDate = af.publishedAt?.stringValue || matchedArt.updateTime;
            const artModDate = matchedArt.updateTime || af.publishedAt?.stringValue;
            const artAuthorName = (af.authorName?.stringValue || brandName).trim();
            const artAuthorSlug = slugifyServer(artAuthorName) || 'editorial-team';
            const publisherLogoUrl = toSafeAbsoluteUrl(gf?.logoUrl?.stringValue, baseUrl);

            title = af.seoTitle?.stringValue || `${artTitle} – ${brandName}`;
            description = artMetaDesc;
            ogImage =
              toSafeAbsoluteUrl(af.ogImage?.stringValue || af.featuredImage?.stringValue, baseUrl) ||
              defaultImg;
            ogType = 'article';
            if (af.canonicalUrl?.stringValue) canonical = af.canonicalUrl.stringValue;
            if (af.noIndex?.booleanValue) noIndex = true;

            const stripPlain = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            const rawAuthoredFaqs = (af.faqs?.arrayValue?.values || [])
              .map((v) => ({
                question: stripPlain(v.mapValue?.fields?.question?.stringValue || ''),
                answer: stripPlain(v.mapValue?.fields?.answer?.stringValue || ''),
              }))
              .filter((f) => f.question && f.answer);

            const itemLabel = artProductName || artTitle;
            const catLower = artCatName.toLowerCase();
            const effectiveServerFaqs =
              rawAuthoredFaqs.length > 0
                ? rawAuthoredFaqs
                : artIsReview
                  ? [
                      {
                        question: `How does ${brandName} evaluate ${itemLabel}?`,
                        answer: `We test every ${catLower} pick in calm, real-world daily routines, focusing on tactile materials, everyday ease of use, and long-term value before recommending it.`,
                      },
                      {
                        question: `Is ${itemLabel} worth choosing for everyday routines?`,
                        answer:
                          stripPlain(artWhoShouldBuy || artVerdict) ||
                          `Yes, if you appreciate thoughtful craftsmanship and understated everyday utility, ${itemLabel} fits effortlessly into a quiet daily ritual.`,
                      },
                      {
                        question: 'Where can I check current pricing and availability?',
                        answer:
                          'Availability and current pricing can be checked directly through the verified retailer button in this review. Purchasing via affiliate links supports our independent testing at no extra cost to you.',
                      },
                    ]
                  : [
                      {
                        question: `What does this ${catLower} guide cover?`,
                        answer:
                          stripPlain(artShortDesc) ||
                          `This guide explores practical ${catLower} ideas, thoughtful everyday routines, and curated takeaways curated by ${brandName}.`,
                      },
                      {
                        question: `How does ${brandName} curate its ${catLower} recommendations?`,
                        answer: `Our editorial team evaluates each ${catLower} recommendation through calm, practical daily use, prioritizing quality, simplicity, and lasting value.`,
                      },
                      {
                        question: 'Who will find this article most helpful?',
                        answer:
                          stripPlain(artWhoShouldBuy || artVerdict) ||
                          `Anyone looking for serene, approachable ${catLower} inspiration without clutter or trend-chasing will get the most from this guide.`,
                      },
                    ];

            const organizationId = `${baseUrl}/#organization`;
            const breadcrumbItems: Array<Record<string, unknown>> = [
              { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
              ...(artCatSlug
                ? [
                    {
                      '@type': 'ListItem',
                      position: 2,
                      name: artCatName,
                      item: `${baseUrl}/${artCatSlug}`,
                    },
                  ]
                : []),
              ...(artCatSlug && artSubSlug
                ? [
                    {
                      '@type': 'ListItem',
                      position: 3,
                      name: artSubName,
                      item: `${baseUrl}/${artCatSlug}/${artSubSlug}`,
                    },
                  ]
                : []),
            ];
            breadcrumbItems.push({
              '@type': 'ListItem',
              position: breadcrumbItems.length + 1,
              name: artTitle,
              item: canonical,
            });

            const authorRef: Record<string, unknown> = {
              '@type': 'Person',
              '@id': `${baseUrl}/authors/${encodeURIComponent(artAuthorSlug)}#person`,
              name: artAuthorName,
              url: `${baseUrl}/authors/${encodeURIComponent(artAuthorSlug)}`,
            };

            ssrJsonLd = {
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': 'Organization',
                  '@id': organizationId,
                  name: brandName,
                  url: baseUrl,
                  ...(publisherLogoUrl
                    ? { logo: { '@type': 'ImageObject', url: publisherLogoUrl } }
                    : {}),
                },
                {
                  '@type': ['Article', 'BlogPosting'],
                  '@id': `${canonical}#article`,
                  headline: title,
                  description: artMetaDesc,
                  url: canonical,
                  inLanguage: 'en-US',
                  ...(ogImage ? { image: ogImage } : {}),
                  ...(artPubDate ? { datePublished: artPubDate } : {}),
                  ...(artModDate ? { dateModified: artModDate } : {}),
                  mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
                  author: authorRef,
                  publisher: { '@id': organizationId },
                  articleSection: artCatName,
                },
                ...(artIsReview && artRating > 0
                  ? [
                      {
                        '@type': 'Product',
                        '@id': `${canonical}#product`,
                        name: itemLabel,
                        description: artShortDesc || artMetaDesc,
                        ...(ogImage ? { image: ogImage } : {}),
                        review: {
                          '@type': 'Review',
                          '@id': `${canonical}#review`,
                          name: title,
                          reviewBody: artVerdict || artMetaDesc,
                          url: canonical,
                          author: authorRef,
                          publisher: { '@id': organizationId },
                          ...(artPubDate ? { datePublished: artPubDate } : {}),
                          ...(artModDate ? { dateModified: artModDate } : {}),
                          reviewRating: {
                            '@type': 'Rating',
                            ratingValue: Number(artRating.toFixed(1)),
                            bestRating: 5,
                            worstRating: 1,
                          },
                        },
                      },
                    ]
                  : []),
                {
                  '@type': 'BreadcrumbList',
                  '@id': `${canonical}#breadcrumb`,
                  itemListElement: breadcrumbItems,
                },
                {
                  '@type': 'FAQPage',
                  '@id': `${canonical}#faq`,
                  url: canonical,
                  inLanguage: 'en-US',
                  mainEntity: effectiveServerFaqs.map((faq) => ({
                    '@type': 'Question',
                    name: faq.question,
                    acceptedAnswer: {
                      '@type': 'Answer',
                      text: faq.answer,
                    },
                  })),
                },
              ],
            };
          }
        } else if (segments.length === 1 || segments.length === 2) {
          const targetSlug = segments[segments.length - 1];
          const matchedCat = snapshot.categories.find(
            (c) =>
              c.fields?.slug?.stringValue === targetSlug &&
              (segments.length === 1
                ? !c.fields?.parentSlug?.stringValue
                : c.fields?.parentSlug?.stringValue === segments[0])
          );
          if (matchedCat) {
            const cf = matchedCat.fields || {};
            title = cf.seoTitle?.stringValue || `${cf.name?.stringValue || targetSlug} Reviews – ${brandName}`;
            description = cf.seoDescription?.stringValue || cf.description?.stringValue || defaultDesc;
            ogImage = toSafeAbsoluteUrl(cf.bannerImage?.stringValue, baseUrl) || defaultImg;
          }
        }

        const safeTitle = escapeHtmlAttr(title);
        const safeDesc = escapeHtmlAttr(description);
        const safeCanonical = escapeHtmlAttr(canonical);
        const safeImg = ogImage ? escapeHtmlAttr(ogImage) : '';

        let outHtml = htmlTemplate
          .replace(/<title>[^<]*<\/title>/i, `<title>${safeTitle}</title>`)
          .replace(
            /<meta\s+name="description"[^>]*>/i,
            `<meta name="description" content="${safeDesc}" />`
          )
          .replace(
            /<meta\s+property="og:title"[^>]*>/i,
            `<meta property="og:title" content="${safeTitle}" />`
          )
          .replace(
            /<meta\s+property="og:description"[^>]*>/i,
            `<meta property="og:description" content="${safeDesc}" />`
          )
          .replace(
            /<meta\s+property="og:type"[^>]*>/i,
            `<meta property="og:type" content="${ogType}" />`
          )
          .replace(
            /<meta\s+name="twitter:title"[^>]*>/i,
            `<meta name="twitter:title" content="${safeTitle}" />`
          )
          .replace(
            /<meta\s+name="twitter:description"[^>]*>/i,
            `<meta name="twitter:description" content="${safeDesc}" />`
          )
          .replace(
            /<!--canonical-placeholder-->|<link\s+rel="canonical"[^>]*>/i,
            `<link rel="canonical" href="${safeCanonical}" />`
          )
          .replace(
            /<meta\s+name="robots"[^>]*>/i,
            `<meta name="robots" content="${
              noIndex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large, max-snippet:-1'
            }" />`
          );

        const extraTags = [
          `<meta property="og:url" content="${safeCanonical}" />`,
          ...profileMetaTags,
          ...(safeImg
            ? [
                `<meta property="og:image" content="${safeImg}" />`,
                `<meta name="twitter:image" content="${safeImg}" />`,
              ]
            : []),
        ].join('\n    ');

        if (ssrJsonLd) {
          const safeJson = JSON.stringify(ssrJsonLd).replace(/</g, '\\u003c');
          outHtml = outHtml.replace(
            /<script\s+id="softlife-jsonld"\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
            `<script id="softlife-jsonld" type="application/ld+json">${safeJson}</script>`
          );
        }

        outHtml = outHtml.replace('</head>', `    ${extraTags}\n  </head>`);
        if (noIndex) {
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        }
        res
          .setHeader('Cache-Control', 'no-cache')
          .setHeader('X-Content-Type-Options', 'nosniff')
          .type('text/html')
          .send(outHtml);
      } catch {
        res.sendFile(distIndexPath);
      }
    });
  }

  const readCliArg = (flag: string): string | undefined => {
    const args = process.argv.slice(2);
    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i];
      if (arg === flag && args[i + 1]) return args[i + 1];
      if (arg.startsWith(`${flag}=`)) return arg.slice(flag.length + 1);
    }
    return undefined;
  };

  const cliPort = Number(readCliArg('--port'));
  const port = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT) || 3000;
  const host = readCliArg('--host') || '0.0.0.0';

  const server = app.listen(port, host, () => {
    console.log(`SoftLifePicks server listening on http://${host}:${port}`);
    startAffiliateWeeklyCronScheduler();
    startSeoDigestWeeklyScheduler();
  });
  server.on('error', (err) => {
    console.error(`Failed to bind SoftLifePicks server on ${host}:${port}:`, err);
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SoftLifePicks server:', err);
  process.exit(1);
});
