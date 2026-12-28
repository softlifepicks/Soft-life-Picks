import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

export type BacklinkLinkRel = 'dofollow' | 'nofollow' | 'sponsored' | 'ugc' | 'unknown';
export type BacklinkStatus = 'new' | 'active' | 'lost' | 'bot-blocked' | 'unreachable';
export type BacklinkSource = 'manual' | 'csv' | 'auto-scan';

export interface SeoBacklink {
  id: string;
  referringDomain: string;
  sourceUrl: string;
  targetUrl: string;
  articleId: string;
  articleTitle: string;
  anchorText: string;
  linkRel: BacklinkLinkRel;
  status: BacklinkStatus;
  firstSeenDate: string;
  lastCheckedAt: string;
  lastSeenAt: string;
  lostAt: string;
  httpStatus: number;
  lastCheckDetail: string;
  source: BacklinkSource;
  notes: string;
  recordedBy: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface CreateBacklinkInput {
  sourceUrl: string;
  targetUrl: string;
  articleId?: string;
  articleTitle?: string;
  anchorText?: string;
  linkRel?: BacklinkLinkRel;
  firstSeenDate?: string;
  source?: BacklinkSource;
  notes?: string;
}

export interface BacklinkVerifyOutcome {
  id: string;
  status: 'found' | 'lost' | 'bot-blocked' | 'unreachable';
  httpStatus: number;
  anchorText: string;
  linkRel: BacklinkLinkRel;
  foundHref: string;
  detail: string;
}

export interface BacklinkSummary {
  totalLinks: number;
  uniqueDomains: number;
  activeDomains: number;
  newLinks30d: number;
  lostLinks: number;
  lostLinks30d: number;
  dofollowCount: number;
  dofollowPct: number;
  botBlockedCount: number;
  unreachableCount: number;
  topArticles: Array<{
    key: string;
    articleId: string;
    title: string;
    targetUrl: string;
    domainsCount: number;
    liveCount: number;
    lostCount: number;
  }>;
  monthlyMovement: Array<{
    month: string;
    label: string;
    gained: number;
    lost: number;
  }>;
}

const COLLECTION_PATH = 'seoBacklinks';
const DATE_KEY_RE = /^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
const VALID_RELS = new Set<BacklinkLinkRel>(['dofollow', 'nofollow', 'sponsored', 'ugc', 'unknown']);
const VALID_STATUSES = new Set<BacklinkStatus>(['new', 'active', 'lost', 'bot-blocked', 'unreachable']);

function makeBacklinkId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `bl-${Date.now().toString(36)}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function getTodayDateKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

export function normalizeHttpUrl(raw: string): string | null {
  let trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.toString().slice(0, 600);
  } catch {
    return null;
  }
}

export function extractDomainFromUrl(raw: string): string {
  const normalized = normalizeHttpUrl(raw);
  if (!normalized) return '';
  try {
    return new URL(normalized).hostname.toLowerCase().replace(/^www\./, '').slice(0, 160);
  } catch {
    return '';
  }
}

function clampHttpStatus(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(999, Math.round(val)));
}

function normalizeIso(raw: unknown): string {
  if (raw instanceof Timestamp) return raw.toDate().toISOString();
  if (typeof raw === 'string' && !Number.isNaN(new Date(raw).getTime())) {
    return new Date(raw).toISOString();
  }
  if (
    raw &&
    typeof raw === 'object' &&
    'toDate' in raw &&
    typeof (raw as { toDate?: unknown }).toDate === 'function'
  ) {
    const dt = (raw as { toDate: () => Date }).toDate();
    if (dt instanceof Date && !Number.isNaN(dt.getTime())) return dt.toISOString();
  }
  return '';
}

function isWithinDays(isoOrDate: string, days: number): boolean {
  if (!isoOrDate) return false;
  const ts = new Date(isoOrDate).getTime();
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts <= days * 24 * 60 * 60 * 1000;
}

export async function fetchSeoBacklinks(maxItems = 200): Promise<SeoBacklink[]> {
  if (!auth.currentUser?.uid) return [];
  const boundedLimit = Math.max(1, Math.min(250, Math.round(maxItems)));
  try {
    const q = query(
      collection(db, COLLECTION_PATH),
      orderBy('updatedAt', 'desc'),
      limit(boundedLimit)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      const rawRel = typeof data.linkRel === 'string' ? (data.linkRel as BacklinkLinkRel) : 'unknown';
      const rawStatus = typeof data.status === 'string' ? (data.status as BacklinkStatus) : 'new';
      const rawSource = typeof data.source === 'string' ? data.source : 'manual';
      const source: BacklinkSource =
        rawSource === 'csv' || rawSource === 'auto-scan' ? rawSource : 'manual';
      const firstSeenRaw = typeof data.firstSeenDate === 'string' ? data.firstSeenDate : '';
      return {
        id: typeof data.id === 'string' ? data.id : docSnap.id,
        referringDomain:
          typeof data.referringDomain === 'string' ? data.referringDomain : '',
        sourceUrl: typeof data.sourceUrl === 'string' ? data.sourceUrl : '',
        targetUrl: typeof data.targetUrl === 'string' ? data.targetUrl : '',
        articleId: typeof data.articleId === 'string' ? data.articleId : '',
        articleTitle: typeof data.articleTitle === 'string' ? data.articleTitle : '',
        anchorText: typeof data.anchorText === 'string' ? data.anchorText : '',
        linkRel: VALID_RELS.has(rawRel) ? rawRel : 'unknown',
        status: VALID_STATUSES.has(rawStatus) ? rawStatus : 'new',
        firstSeenDate: DATE_KEY_RE.test(firstSeenRaw) ? firstSeenRaw : getTodayDateKey(),
        lastCheckedAt: typeof data.lastCheckedAt === 'string' ? data.lastCheckedAt : '',
        lastSeenAt: typeof data.lastSeenAt === 'string' ? data.lastSeenAt : '',
        lostAt: typeof data.lostAt === 'string' ? data.lostAt : '',
        httpStatus: clampHttpStatus(Number(data.httpStatus ?? 0)),
        lastCheckDetail:
          typeof data.lastCheckDetail === 'string' ? data.lastCheckDetail : '',
        source,
        notes: typeof data.notes === 'string' ? data.notes : '',
        recordedBy: typeof data.recordedBy === 'string' ? data.recordedBy : '',
        createdAtIso: normalizeIso(data.createdAt),
        updatedAtIso: normalizeIso(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, COLLECTION_PATH);
  }
}

export async function createSeoBacklink(input: CreateBacklinkInput): Promise<SeoBacklink> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Sign in with an editor or admin account to add backlinks.');
  }

  const sourceUrl = normalizeHttpUrl(input.sourceUrl);
  const targetUrl = normalizeHttpUrl(input.targetUrl);
  if (!sourceUrl) {
    throw new Error('Enter a valid referring page URL (starting with https://).');
  }
  if (!targetUrl) {
    throw new Error('Enter a valid SoftLifePicks target URL (starting with https://).');
  }
  const referringDomain = extractDomainFromUrl(sourceUrl);
  if (referringDomain.length < 3) {
    throw new Error('Could not determine a valid referring domain from that URL.');
  }

  const id = makeBacklinkId();
  const today = getTodayDateKey();
  const firstSeenDate =
    input.firstSeenDate && DATE_KEY_RE.test(input.firstSeenDate)
      ? input.firstSeenDate
      : today;
  const linkRel: BacklinkLinkRel =
    input.linkRel && VALID_RELS.has(input.linkRel) ? input.linkRel : 'unknown';
  const source: BacklinkSource =
    input.source === 'csv' || input.source === 'auto-scan' ? input.source : 'manual';
  const status: BacklinkStatus = isWithinDays(firstSeenDate, 14) ? 'new' : 'active';

  const docPayload: Record<string, unknown> = {
    id,
    referringDomain: referringDomain.slice(0, 160),
    sourceUrl: sourceUrl.slice(0, 600),
    targetUrl: targetUrl.slice(0, 600),
    articleId: (input.articleId || '').trim().slice(0, 128),
    articleTitle: (input.articleTitle || '').trim().slice(0, 240),
    anchorText: (input.anchorText || '').trim().slice(0, 200),
    linkRel,
    status,
    firstSeenDate,
    lastCheckedAt: '',
    lastSeenAt: '',
    lostAt: '',
    httpStatus: 0,
    lastCheckDetail: 'Pending first live verification',
    source,
    notes: (input.notes || '').trim().slice(0, 400),
    recordedBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, COLLECTION_PATH, id), docPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${COLLECTION_PATH}/${id}`);
  }

  const nowIso = new Date().toISOString();
  return {
    id,
    referringDomain: docPayload.referringDomain as string,
    sourceUrl: docPayload.sourceUrl as string,
    targetUrl: docPayload.targetUrl as string,
    articleId: docPayload.articleId as string,
    articleTitle: docPayload.articleTitle as string,
    anchorText: docPayload.anchorText as string,
    linkRel,
    status,
    firstSeenDate,
    lastCheckedAt: '',
    lastSeenAt: '',
    lostAt: '',
    httpStatus: 0,
    lastCheckDetail: 'Pending first live verification',
    source,
    notes: docPayload.notes as string,
    recordedBy: uid,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
}

export async function applyBacklinkVerificationOutcome(
  existing: SeoBacklink,
  outcome: BacklinkVerifyOutcome,
  checkedAtIso: string
): Promise<SeoBacklink> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Sign in with an editor or admin account to update backlink status.');
  }

  let nextStatus: BacklinkStatus = existing.status;
  let nextLastSeenAt = existing.lastSeenAt;
  let nextLostAt = existing.lostAt;
  let nextAnchor = existing.anchorText;
  let nextRel = existing.linkRel;

  if (outcome.status === 'found') {
    const isFresh =
      existing.status === 'lost' || isWithinDays(existing.firstSeenDate, 14) || !existing.lastSeenAt;
    nextStatus = isFresh ? 'new' : 'active';
    nextLastSeenAt = checkedAtIso;
    nextLostAt = '';
    if (outcome.anchorText) nextAnchor = outcome.anchorText.slice(0, 200);
    if (VALID_RELS.has(outcome.linkRel)) nextRel = outcome.linkRel;
  } else if (outcome.status === 'lost') {
    nextStatus = 'lost';
    if (!nextLostAt) nextLostAt = checkedAtIso;
  } else if (outcome.status === 'bot-blocked') {
    nextStatus = 'bot-blocked';
  } else {
    nextStatus = 'unreachable';
  }

  const updateFields = {
    status: nextStatus,
    anchorText: nextAnchor,
    linkRel: nextRel,
    lastCheckedAt: checkedAtIso.slice(0, 64),
    lastSeenAt: nextLastSeenAt.slice(0, 64),
    lostAt: nextLostAt.slice(0, 64),
    httpStatus: clampHttpStatus(outcome.httpStatus),
    lastCheckDetail: (outcome.detail || '').slice(0, 300),
    recordedBy: uid,
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, COLLECTION_PATH, existing.id), updateFields);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_PATH}/${existing.id}`);
  }

  return {
    ...existing,
    status: nextStatus,
    anchorText: nextAnchor,
    linkRel: nextRel,
    lastCheckedAt: updateFields.lastCheckedAt,
    lastSeenAt: updateFields.lastSeenAt,
    lostAt: updateFields.lostAt,
    httpStatus: updateFields.httpStatus,
    lastCheckDetail: updateFields.lastCheckDetail,
    recordedBy: uid,
    updatedAtIso: checkedAtIso,
  };
}

export async function updateBacklinkManualStatus(
  existing: SeoBacklink,
  nextStatus: BacklinkStatus
): Promise<SeoBacklink> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Sign in with an editor or admin account to update backlinks.');
  }

  const nowIso = new Date().toISOString();
  const nextLostAt = nextStatus === 'lost' ? existing.lostAt || nowIso : '';
  const nextLastSeenAt =
    nextStatus === 'active' || nextStatus === 'new' ? nowIso : existing.lastSeenAt;

  try {
    await updateDoc(doc(db, COLLECTION_PATH, existing.id), {
      status: nextStatus,
      lostAt: nextLostAt.slice(0, 64),
      lastSeenAt: nextLastSeenAt.slice(0, 64),
      lastCheckDetail: `Manually marked as ${nextStatus}`.slice(0, 300),
      recordedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_PATH}/${existing.id}`);
  }

  return {
    ...existing,
    status: nextStatus,
    lostAt: nextLostAt,
    lastSeenAt: nextLastSeenAt,
    lastCheckDetail: `Manually marked as ${nextStatus}`,
    recordedBy: uid,
    updatedAtIso: nowIso,
  };
}

export async function deleteSeoBacklink(backlinkId: string): Promise<void> {
  if (!backlinkId || !/^[a-zA-Z0-9_-]{1,128}$/.test(backlinkId)) return;
  try {
    await deleteDoc(doc(db, COLLECTION_PATH, backlinkId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_PATH}/${backlinkId}`);
  }
}

export async function verifyBacklinksOnServer(
  items: Array<{ id: string; sourceUrl: string; targetUrl: string }>,
  onBatchProgress?: (done: number, total: number) => void
): Promise<{ checkedAt: string; results: BacklinkVerifyOutcome[] }> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error('Sign in with an editor or admin account to verify backlinks.');
  }

  const batchSize = 20;
  const allResults: BacklinkVerifyOutcome[] = [];
  let checkedAt = new Date().toISOString();

  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const resp = await fetch('/api/seo/backlinks/verify', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ items: batch }),
    });

    const data = (await resp.json().catch(() => ({}))) as {
      error?: string;
      checkedAt?: string;
      results?: BacklinkVerifyOutcome[];
    };

    if (!resp.ok) {
      throw new Error(data.error || `Backlink verification failed (HTTP ${resp.status}).`);
    }

    if (typeof data.checkedAt === 'string') checkedAt = data.checkedAt;
    if (Array.isArray(data.results)) allResults.push(...data.results);
    onBatchProgress?.(Math.min(i + batch.length, items.length), items.length);
  }

  return { checkedAt, results: allResults };
}

export function parseBacklinksCsv(
  csvText: string,
  defaultTargetUrl = 'https://softlifepicks.com'
): CreateBacklinkInput[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const splitRow = (line: string): string[] => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const firstCells = splitRow(lines[0]).map((c) => c.toLowerCase());
  const looksLikeHeader = firstCells.some(
    (c) =>
      c.includes('source') ||
      c.includes('referring') ||
      c.includes('domain') ||
      c.includes('target') ||
      c.includes('url') ||
      c.includes('anchor')
  );

  const findCol = (keywords: string[]) =>
    firstCells.findIndex((h) => keywords.some((kw) => h.includes(kw)));

  const sourceIdx = looksLikeHeader
    ? findCol(['referring page url', 'source url', 'source_url', 'referring url', 'linking site', 'referring domain', 'source', 'from'])
    : 0;
  const targetIdx = looksLikeHeader
    ? findCol(['target url', 'target_url', 'destination', 'target page', 'target', 'to'])
    : 1;
  const anchorIdx = looksLikeHeader ? findCol(['anchor']) : 2;
  const relIdx = looksLikeHeader ? findCol(['rel', 'type', 'attribute', 'dofollow', 'nofollow']) : 3;
  const dateIdx = looksLikeHeader ? findCol(['first seen', 'date', 'discovered']) : -1;

  const startIdx = looksLikeHeader ? 1 : 0;
  const parsed: CreateBacklinkInput[] = [];

  for (let i = startIdx; i < lines.length && parsed.length < 150; i += 1) {
    const cells = splitRow(lines[i]);
    const rawSource = sourceIdx >= 0 ? cells[sourceIdx] || '' : '';
    const sourceUrl = normalizeHttpUrl(rawSource);
    if (!sourceUrl) continue;

    const rawTarget = targetIdx >= 0 ? cells[targetIdx] || '' : '';
    const targetUrl = normalizeHttpUrl(rawTarget) || defaultTargetUrl;
    const anchorText = anchorIdx >= 0 ? (cells[anchorIdx] || '').slice(0, 200) : '';
    const relRaw = relIdx >= 0 ? (cells[relIdx] || '').toLowerCase() : '';
    let linkRel: BacklinkLinkRel = 'unknown';
    if (relRaw.includes('sponsored')) linkRel = 'sponsored';
    else if (relRaw.includes('ugc')) linkRel = 'ugc';
    else if (relRaw.includes('nofollow')) linkRel = 'nofollow';
    else if (relRaw.includes('dofollow') || relRaw === 'follow') linkRel = 'dofollow';

    const rawDate = dateIdx >= 0 ? (cells[dateIdx] || '').slice(0, 10) : '';
    const firstSeenDate = DATE_KEY_RE.test(rawDate) ? rawDate : getTodayDateKey();

    parsed.push({
      sourceUrl,
      targetUrl,
      anchorText,
      linkRel,
      firstSeenDate,
      source: 'csv',
    });
  }

  return parsed;
}

export function computeBacklinkSummary(backlinks: SeoBacklink[]): BacklinkSummary {
  const uniqueDomainsSet = new Set<string>();
  const activeDomainsSet = new Set<string>();
  let newLinks30d = 0;
  let lostLinks = 0;
  let lostLinks30d = 0;
  let dofollowCount = 0;
  let botBlockedCount = 0;
  let unreachableCount = 0;

  const byArticle = new Map<
    string,
    {
      key: string;
      articleId: string;
      title: string;
      targetUrl: string;
      domains: Set<string>;
      liveCount: number;
      lostCount: number;
    }
  >();

  const monthlyMap = new Map<string, { gained: number; lost: number }>();

  const touchMonth = (monthKey: string) => {
    if (!monthlyMap.has(monthKey)) {
      monthlyMap.set(monthKey, { gained: 0, lost: 0 });
    }
    return monthlyMap.get(monthKey)!;
  };

  for (const bl of backlinks) {
    uniqueDomainsSet.add(bl.referringDomain);
    if (bl.status === 'active' || bl.status === 'new') {
      activeDomainsSet.add(bl.referringDomain);
    }
    if (bl.status === 'new' || isWithinDays(bl.firstSeenDate, 30)) {
      newLinks30d += 1;
    }
    if (bl.status === 'lost') {
      lostLinks += 1;
      if (bl.lostAt && isWithinDays(bl.lostAt, 30)) lostLinks30d += 1;
    }
    if (bl.linkRel === 'dofollow') dofollowCount += 1;
    if (bl.status === 'bot-blocked') botBlockedCount += 1;
    if (bl.status === 'unreachable') unreachableCount += 1;

    const artKey = bl.articleId || bl.targetUrl;
    if (!byArticle.has(artKey)) {
      byArticle.set(artKey, {
        key: artKey,
        articleId: bl.articleId,
        title: bl.articleTitle || bl.targetUrl.replace(/^https?:\/\/(www\.)?softlifepicks\.com/i, '') || '/',
        targetUrl: bl.targetUrl,
        domains: new Set(),
        liveCount: 0,
        lostCount: 0,
      });
    }
    const group = byArticle.get(artKey)!;
    group.domains.add(bl.referringDomain);
    if (bl.status === 'active' || bl.status === 'new') group.liveCount += 1;
    if (bl.status === 'lost') group.lostCount += 1;

    if (DATE_KEY_RE.test(bl.firstSeenDate)) {
      touchMonth(bl.firstSeenDate.slice(0, 7)).gained += 1;
    }
    if (bl.lostAt && !Number.isNaN(new Date(bl.lostAt).getTime())) {
      touchMonth(bl.lostAt.slice(0, 7)).lost += 1;
    }
  }

  const topArticles = [...byArticle.values()]
    .map((g) => ({
      key: g.key,
      articleId: g.articleId,
      title: g.title,
      targetUrl: g.targetUrl,
      domainsCount: g.domains.size,
      liveCount: g.liveCount,
      lostCount: g.lostCount,
    }))
    .sort((a, b) => b.domainsCount - a.domainsCount || b.liveCount - a.liveCount)
    .slice(0, 6);

  const monthlyMovement = [...monthlyMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-6)
    .map(([month, counts]) => {
      const [y, m] = month.split('-').map(Number);
      const dt = new Date(y, (m || 1) - 1, 1);
      return {
        month,
        label: dt.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
        gained: counts.gained,
        lost: counts.lost,
      };
    });

  const liveOrKnown = backlinks.filter((b) => b.linkRel !== 'unknown').length;
  const dofollowPct = liveOrKnown > 0 ? Math.round((dofollowCount / liveOrKnown) * 100) : 0;

  return {
    totalLinks: backlinks.length,
    uniqueDomains: uniqueDomainsSet.size,
    activeDomains: activeDomainsSet.size,
    newLinks30d,
    lostLinks,
    lostLinks30d,
    dofollowCount,
    dofollowPct,
    botBlockedCount,
    unreachableCount,
    topArticles,
    monthlyMovement,
  };
}

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function exportBacklinksCsv(backlinks: SeoBacklink[]): void {
  const header = [
    'Referring Domain',
    'Source URL',
    'Target URL',
    'Article Title',
    'Anchor Text',
    'Link Rel',
    'Status',
    'First Seen',
    'Last Checked',
    'Lost At',
    'HTTP Status',
    'Detail',
  ];
  const rows = backlinks.map((b) =>
    [
      b.referringDomain,
      b.sourceUrl,
      b.targetUrl,
      b.articleTitle,
      b.anchorText,
      b.linkRel,
      b.status,
      b.firstSeenDate,
      b.lastCheckedAt,
      b.lostAt,
      b.httpStatus,
      b.lastCheckDetail,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  const blob = new Blob([[header.join(','), ...rows].join('\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `softlifepicks-backlinks-${getTodayDateKey()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
