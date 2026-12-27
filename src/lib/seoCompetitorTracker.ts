import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

export type ComparisonOutcome = 'winning' | 'tied' | 'losing' | 'gap' | 'unranked';

export interface SeoCompetitor {
  id: string;
  name: string;
  domain: string;
  niche: string;
  recordedBy: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface SeoCompetitorInput {
  id?: string;
  name: string;
  domain: string;
  niche?: string;
}

export interface SeoCompetitorRanking {
  id: string;
  keyword: string;
  competitorId: string;
  competitorName: string;
  competitorDomain: string;
  ourPosition: number; // 0 = not ranking in top 100
  competitorPosition: number; // 0 = not ranking in top 100
  ourUrl: string;
  competitorUrl: string;
  monthlyVolume: number;
  notes: string;
  checkedDate: string; // YYYY-MM-DD
  recordedBy: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface SeoCompetitorRankingInput {
  id?: string;
  keyword: string;
  competitorId: string;
  competitorName: string;
  competitorDomain: string;
  ourPosition: number;
  competitorPosition: number;
  ourUrl?: string;
  competitorUrl?: string;
  monthlyVolume?: number;
  notes?: string;
  checkedDate?: string;
}

export interface CompetitorPreset {
  name: string;
  domain: string;
  niche: string;
}

/**
 * Real well-known feminine lifestyle publication domains ONLY.
 * No fabricated ranking metrics are stored or implied.
 */
export const PRESET_FEMININE_COMPETITORS: CompetitorPreset[] = [
  {
    name: 'The Everygirl',
    domain: 'theeverygirl.com',
    niche: 'Career, wellness, home & lifestyle',
  },
  {
    name: 'Who What Wear',
    domain: 'whowhatwear.com',
    niche: 'Fashion edits, beauty & style reviews',
  },
  {
    name: 'Byrdie',
    domain: 'byrdie.com',
    niche: 'Beauty, skincare & wellness reviews',
  },
  {
    name: 'Camille Styles',
    domain: 'camillestyles.com',
    niche: 'Wellness, home living & clean beauty',
  },
  {
    name: 'Apartment Therapy',
    domain: 'apartmenttherapy.com',
    niche: 'Home decor, organization & small spaces',
  },
  {
    name: 'PureWow',
    domain: 'purewow.com',
    niche: 'Lifestyle, fashion, beauty & home',
  },
];

export interface CompetitorChartDatum {
  competitorId: string;
  competitorName: string;
  competitorDomain: string;
  trackedCount: number;
  winning: number;
  tied: number;
  losing: number;
  gap: number;
  unranked: number;
  ourAvgPosition: number | null;
  competitorAvgPosition: number | null;
}

export interface CompetitorSummary {
  totalCompetitors: number;
  totalTracked: number;
  winningCount: number;
  tiedCount: number;
  losingCount: number;
  gapCount: number;
  unrankedCount: number;
  ourAvgPosition: number | null;
  competitorAvgPosition: number | null;
  byCompetitor: CompetitorChartDatum[];
}

const COMPETITORS_COLLECTION = 'seoCompetitors';
const RANKINGS_COLLECTION = 'seoCompetitorRankings';

export function normalizeDomain(raw: string): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .split('/')[0]
    .split('?')[0]
    .replace(/[^a-z0-9.-]/g, '')
    .slice(0, 160);
}

export function slugifyCompetitorId(domainOrName: string): string {
  const cleaned = normalizeDomain(domainOrName)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return `comp_${cleaned || Date.now().toString(36)}`;
}

export function makeRankingId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `cmp_${Date.now().toString(36)}_${rand}`;
}

export function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function clampFloat(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, Math.round(value * 10) / 10));
}

function clampInt(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, Math.round(value)));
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
  return new Date().toISOString();
}

export function classifyRankingComparison(
  ourPosition: number,
  competitorPosition: number
): ComparisonOutcome {
  const ourRanked = ourPosition > 0;
  const compRanked = competitorPosition > 0;
  if (!ourRanked && compRanked) return 'gap';
  if (ourRanked && !compRanked) return 'winning';
  if (!ourRanked && !compRanked) return 'unranked';
  if (ourPosition < competitorPosition) return 'winning';
  if (ourPosition > competitorPosition) return 'losing';
  return 'tied';
}

export function getPositionDelta(ourPosition: number, competitorPosition: number): number | null {
  if (ourPosition <= 0 || competitorPosition <= 0) return null;
  // Positive delta means SoftLifePicks ranks better (e.g., #3 vs #8 => +5 ahead)
  return Math.round((competitorPosition - ourPosition) * 10) / 10;
}

export function computeCompetitorSummary(
  competitors: SeoCompetitor[],
  rankings: SeoCompetitorRanking[]
): CompetitorSummary {
  let winningCount = 0;
  let tiedCount = 0;
  let losingCount = 0;
  let gapCount = 0;
  let unrankedCount = 0;
  let ourSum = 0;
  let ourCount = 0;
  let compSum = 0;
  let compCount = 0;

  const perComp = new Map<
    string,
    {
      competitorId: string;
      competitorName: string;
      competitorDomain: string;
      trackedCount: number;
      winning: number;
      tied: number;
      losing: number;
      gap: number;
      unranked: number;
      ourSum: number;
      ourCount: number;
      compSum: number;
      compCount: number;
    }
  >();

  for (const c of competitors) {
    perComp.set(c.id, {
      competitorId: c.id,
      competitorName: c.name,
      competitorDomain: c.domain,
      trackedCount: 0,
      winning: 0,
      tied: 0,
      losing: 0,
      gap: 0,
      unranked: 0,
      ourSum: 0,
      ourCount: 0,
      compSum: 0,
      compCount: 0,
    });
  }

  for (const r of rankings) {
    const outcome = classifyRankingComparison(r.ourPosition, r.competitorPosition);
    if (outcome === 'winning') winningCount += 1;
    else if (outcome === 'tied') tiedCount += 1;
    else if (outcome === 'losing') losingCount += 1;
    else if (outcome === 'gap') gapCount += 1;
    else unrankedCount += 1;

    if (r.ourPosition > 0) {
      ourSum += r.ourPosition;
      ourCount += 1;
    }
    if (r.competitorPosition > 0) {
      compSum += r.competitorPosition;
      compCount += 1;
    }

    const bucket = perComp.get(r.competitorId) || {
      competitorId: r.competitorId,
      competitorName: r.competitorName,
      competitorDomain: r.competitorDomain,
      trackedCount: 0,
      winning: 0,
      tied: 0,
      losing: 0,
      gap: 0,
      unranked: 0,
      ourSum: 0,
      ourCount: 0,
      compSum: 0,
      compCount: 0,
    };
    bucket.trackedCount += 1;
    bucket[outcome] += 1;
    if (r.ourPosition > 0) {
      bucket.ourSum += r.ourPosition;
      bucket.ourCount += 1;
    }
    if (r.competitorPosition > 0) {
      bucket.compSum += r.competitorPosition;
      bucket.compCount += 1;
    }
    perComp.set(r.competitorId, bucket);
  }

  const byCompetitor: CompetitorChartDatum[] = Array.from(perComp.values())
    .map((b) => ({
      competitorId: b.competitorId,
      competitorName: b.competitorName,
      competitorDomain: b.competitorDomain,
      trackedCount: b.trackedCount,
      winning: b.winning,
      tied: b.tied,
      losing: b.losing,
      gap: b.gap,
      unranked: b.unranked,
      ourAvgPosition: b.ourCount > 0 ? Math.round((b.ourSum / b.ourCount) * 10) / 10 : null,
      competitorAvgPosition:
        b.compCount > 0 ? Math.round((b.compSum / b.compCount) * 10) / 10 : null,
    }))
    .sort((a, b) => b.trackedCount - a.trackedCount || a.competitorName.localeCompare(b.competitorName));

  return {
    totalCompetitors: competitors.length,
    totalTracked: rankings.length,
    winningCount,
    tiedCount,
    losingCount,
    gapCount,
    unrankedCount,
    ourAvgPosition: ourCount > 0 ? Math.round((ourSum / ourCount) * 10) / 10 : null,
    competitorAvgPosition: compCount > 0 ? Math.round((compSum / compCount) * 10) / 10 : null,
    byCompetitor,
  };
}

export async function fetchSeoCompetitors(maxItems = 50): Promise<SeoCompetitor[]> {
  if (!auth.currentUser?.uid) return [];
  const boundedLimit = Math.max(1, Math.min(100, Math.round(maxItems)));
  try {
    const q = query(
      collection(db, COMPETITORS_COLLECTION),
      orderBy('name', 'asc'),
      limit(boundedLimit)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      return {
        id: typeof d.id === 'string' ? d.id : docSnap.id,
        name: typeof d.name === 'string' ? d.name : docSnap.id,
        domain: typeof d.domain === 'string' ? d.domain : '',
        niche: typeof d.niche === 'string' ? d.niche : '',
        recordedBy: typeof d.recordedBy === 'string' ? d.recordedBy : '',
        createdAtIso: normalizeIso(d.createdAt),
        updatedAtIso: normalizeIso(d.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, COMPETITORS_COLLECTION);
  }
}

export async function saveSeoCompetitor(input: SeoCompetitorInput): Promise<SeoCompetitor> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Sign in with an editor or admin account to manage competitors.');
  }

  const name = (input.name || '').trim().slice(0, 100);
  const domain = normalizeDomain(input.domain);
  const niche = (input.niche || '').trim().slice(0, 120);

  if (!name) throw new Error('Competitor name is required.');
  if (domain.length < 3 || !domain.includes('.')) {
    throw new Error('Enter a valid competitor domain (for example, theeverygirl.com).');
  }

  const id = (input.id || slugifyCompetitorId(domain)).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const ref = doc(db, COMPETITORS_COLLECTION, id);

  try {
    const existingSnap = await getDoc(ref);
    await setDoc(ref, {
      id,
      name,
      domain,
      niche,
      recordedBy: uid,
      createdAt: existingSnap.exists() ? existingSnap.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${COMPETITORS_COLLECTION}/${id}`);
  }

  const nowIso = new Date().toISOString();
  return {
    id,
    name,
    domain,
    niche,
    recordedBy: uid,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
}

export async function deleteSeoCompetitor(competitorId: string): Promise<void> {
  if (!competitorId) return;
  try {
    await deleteDoc(doc(db, COMPETITORS_COLLECTION, competitorId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${COMPETITORS_COLLECTION}/${competitorId}`);
  }
}

export async function fetchSeoCompetitorRankings(maxItems = 100): Promise<SeoCompetitorRanking[]> {
  if (!auth.currentUser?.uid) return [];
  const boundedLimit = Math.max(1, Math.min(200, Math.round(maxItems)));
  try {
    const q = query(
      collection(db, RANKINGS_COLLECTION),
      orderBy('updatedAt', 'desc'),
      limit(boundedLimit)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      return {
        id: typeof d.id === 'string' ? d.id : docSnap.id,
        keyword: typeof d.keyword === 'string' ? d.keyword : '',
        competitorId: typeof d.competitorId === 'string' ? d.competitorId : '',
        competitorName: typeof d.competitorName === 'string' ? d.competitorName : '',
        competitorDomain: typeof d.competitorDomain === 'string' ? d.competitorDomain : '',
        ourPosition: clampFloat(Number(d.ourPosition ?? 0), 100),
        competitorPosition: clampFloat(Number(d.competitorPosition ?? 0), 100),
        ourUrl: typeof d.ourUrl === 'string' ? d.ourUrl : '',
        competitorUrl: typeof d.competitorUrl === 'string' ? d.competitorUrl : '',
        monthlyVolume: clampInt(Number(d.monthlyVolume ?? 0), 10000000),
        notes: typeof d.notes === 'string' ? d.notes : '',
        checkedDate:
          typeof d.checkedDate === 'string' && d.checkedDate.length >= 7
            ? d.checkedDate.slice(0, 20)
            : getTodayDateString(),
        recordedBy: typeof d.recordedBy === 'string' ? d.recordedBy : '',
        createdAtIso: normalizeIso(d.createdAt),
        updatedAtIso: normalizeIso(d.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, RANKINGS_COLLECTION);
  }
}

export async function saveSeoCompetitorRanking(
  input: SeoCompetitorRankingInput
): Promise<SeoCompetitorRanking> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Sign in with an editor or admin account to save competitor rankings.');
  }

  const keyword = (input.keyword || '').trim().slice(0, 160);
  const competitorId = (input.competitorId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const competitorName = (input.competitorName || '').trim().slice(0, 100);
  const competitorDomain = normalizeDomain(input.competitorDomain);

  if (!keyword) throw new Error('Target keyword is required.');
  if (!competitorId || !competitorName || competitorDomain.length < 3) {
    throw new Error('Choose a valid tracked competitor.');
  }

  const ourPosition = clampFloat(Number(input.ourPosition ?? 0), 100);
  const competitorPosition = clampFloat(Number(input.competitorPosition ?? 0), 100);
  const ourUrl = (input.ourUrl || '').trim().slice(0, 600);
  const competitorUrl = (input.competitorUrl || '').trim().slice(0, 600);
  const monthlyVolume = clampInt(Number(input.monthlyVolume ?? 0), 10000000);
  const notes = (input.notes || '').trim().slice(0, 300);
  const rawDate = (input.checkedDate || '').trim();
  const checkedDate =
    rawDate.length >= 7 && rawDate.length <= 20 ? rawDate : getTodayDateString();

  const id = (input.id || makeRankingId()).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const ref = doc(db, RANKINGS_COLLECTION, id);

  try {
    const existingSnap = await getDoc(ref);
    await setDoc(ref, {
      id,
      keyword,
      competitorId,
      competitorName,
      competitorDomain,
      ourPosition,
      competitorPosition,
      ourUrl,
      competitorUrl,
      monthlyVolume,
      notes,
      checkedDate,
      recordedBy: uid,
      createdAt: existingSnap.exists() ? existingSnap.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${RANKINGS_COLLECTION}/${id}`);
  }

  const nowIso = new Date().toISOString();
  return {
    id,
    keyword,
    competitorId,
    competitorName,
    competitorDomain,
    ourPosition,
    competitorPosition,
    ourUrl,
    competitorUrl,
    monthlyVolume,
    notes,
    checkedDate,
    recordedBy: uid,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
}

export async function deleteSeoCompetitorRanking(rankingId: string): Promise<void> {
  if (!rankingId) return;
  try {
    await deleteDoc(doc(db, RANKINGS_COLLECTION, rankingId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${RANKINGS_COLLECTION}/${rankingId}`);
  }
}

function splitCsvRow(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function toCleanNumber(raw?: string): number {
  const cleaned = (raw || '').replace(/[,\s#]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function parseCompetitorRankingsCsv(
  rawCsv: string,
  competitors: SeoCompetitor[]
): {
  entries: SeoCompetitorRankingInput[];
  newCompetitors: SeoCompetitorInput[];
  skippedRows: number;
} {
  const lines = (rawCsv || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return { entries: [], newCompetitors: [], skippedRows: 0 };

  const headers = splitCsvRow(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const findIdx = (names: string[]) =>
    headers.findIndex((h) => names.some((n) => h === n || h.includes(n)));

  const kwIdx = findIdx(['keyword', 'query', 'term']);
  const compIdx = findIdx(['competitordomain', 'domain', 'competitor']);
  const compNameIdx = findIdx(['competitorname', 'site', 'publication']);
  const ourPosIdx = findIdx(['ourposition', 'softlifepicksposition', 'ourrank', 'softlifepicks', 'position']);
  const compPosIdx = findIdx(['competitorposition', 'competitorrank', 'comprank', 'rivalposition']);
  const volIdx = findIdx(['monthlyvolume', 'volume', 'searchvolume']);
  const ourUrlIdx = findIdx(['oururl', 'softlifepicksurl']);
  const compUrlIdx = findIdx(['competitorurl', 'rivalurl', 'compurl']);
  const dateIdx = findIdx(['checkeddate', 'date']);
  const notesIdx = findIdx(['notes', 'note']);

  if (kwIdx === -1 || compIdx === -1) {
    return { entries: [], newCompetitors: [], skippedRows: lines.length - 1 };
  }

  const byDomain = new Map<string, SeoCompetitor>();
  const byName = new Map<string, SeoCompetitor>();
  for (const c of competitors) {
    byDomain.set(normalizeDomain(c.domain), c);
    byName.set(c.name.trim().toLowerCase(), c);
  }

  const pendingNew = new Map<string, SeoCompetitorInput>();
  const entries: SeoCompetitorRankingInput[] = [];
  let skippedRows = 0;

  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvRow(lines[i]);
    const keyword = (cols[kwIdx] || '').trim().slice(0, 160);
    const rawComp = (cols[compIdx] || '').trim();
    if (!keyword || !rawComp) {
      skippedRows += 1;
      continue;
    }

    const domainCandidate = normalizeDomain(rawComp);
    const nameCandidate = (compNameIdx >= 0 && cols[compNameIdx] ? cols[compNameIdx] : rawComp)
      .trim()
      .slice(0, 100);

    const existingComp =
      byDomain.get(domainCandidate) || byName.get(rawComp.toLowerCase()) || byName.get(nameCandidate.toLowerCase());

    let competitorId = existingComp?.id || '';
    let competitorName = existingComp?.name || nameCandidate;
    let competitorDomain = existingComp?.domain || domainCandidate;

    if (!existingComp) {
      if (domainCandidate.length < 3 || !domainCandidate.includes('.')) {
        skippedRows += 1;
        continue;
      }
      competitorId = slugifyCompetitorId(domainCandidate);
      competitorDomain = domainCandidate;
      competitorName = nameCandidate || domainCandidate;
      if (!pendingNew.has(competitorId)) {
        pendingNew.set(competitorId, {
          id: competitorId,
          name: competitorName,
          domain: competitorDomain,
          niche: 'Feminine lifestyle competitor',
        });
      }
    }

    const ourPosition = ourPosIdx >= 0 ? clampFloat(toCleanNumber(cols[ourPosIdx]), 100) : 0;
    const competitorPosition =
      compPosIdx >= 0 ? clampFloat(toCleanNumber(cols[compPosIdx]), 100) : 0;
    const monthlyVolume = volIdx >= 0 ? clampInt(toCleanNumber(cols[volIdx]), 10000000) : 0;
    const ourUrl = ourUrlIdx >= 0 ? (cols[ourUrlIdx] || '').trim().slice(0, 600) : '';
    const competitorUrl = compUrlIdx >= 0 ? (cols[compUrlIdx] || '').trim().slice(0, 600) : '';
    const rawDate = dateIdx >= 0 ? (cols[dateIdx] || '').trim() : '';
    const checkedDate =
      rawDate.length >= 7 && rawDate.length <= 20 ? rawDate : getTodayDateString();
    const notes = notesIdx >= 0 ? (cols[notesIdx] || '').trim().slice(0, 300) : '';

    entries.push({
      keyword,
      competitorId,
      competitorName,
      competitorDomain,
      ourPosition,
      competitorPosition,
      ourUrl,
      competitorUrl,
      monthlyVolume,
      notes,
      checkedDate,
    });
  }

  return {
    entries,
    newCompetitors: Array.from(pendingNew.values()),
    skippedRows,
  };
}

export function buildCompetitorCsvTemplate(): string {
  return [
    'keyword,competitor_name,competitor_domain,our_position,competitor_position,monthly_volume,our_url,competitor_url,checked_date,notes',
    '"best silk pillowcase",Byrdie,byrdie.com,12,4,14800,https://softlifepicks.com/reviews/best-silk-pillowcase,https://www.byrdie.com/best-silk-pillowcases,2026-12-27,"Imported example row - replace with your Search Console / Ahrefs data"',
  ].join('\n');
}

export function exportCompetitorRankingsCsv(rankings: SeoCompetitorRanking[]): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const header = [
    'keyword',
    'competitor_name',
    'competitor_domain',
    'our_position',
    'competitor_position',
    'position_delta',
    'outcome',
    'monthly_volume',
    'our_url',
    'competitor_url',
    'checked_date',
    'notes',
  ].join(',');

  const rows = rankings.map((r) => {
    const outcome = classifyRankingComparison(r.ourPosition, r.competitorPosition);
    const delta = getPositionDelta(r.ourPosition, r.competitorPosition);
    return [
      esc(r.keyword),
      esc(r.competitorName),
      esc(r.competitorDomain),
      r.ourPosition,
      r.competitorPosition,
      delta === null ? '' : delta,
      esc(outcome),
      r.monthlyVolume,
      esc(r.ourUrl),
      esc(r.competitorUrl),
      esc(r.checkedDate),
      esc(r.notes),
    ].join(',');
  });

  return [header, ...rows].join('\n');
}
