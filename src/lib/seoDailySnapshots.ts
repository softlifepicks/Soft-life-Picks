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
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { fetchArticleStats } from './cmsService';
import type { SeoAuditSnapshot } from './seoGradeHistory';

export type SeoDailySnapshotSource = 'auto' | 'manual';

export interface SeoDailySnapshot {
  id: string;
  date: string;
  seoScore: number;
  keywordScore: number;
  metaScore: number;
  schemaScore: number;
  sitemapScore: number;
  googleTraffic: number;
  totalViews: number;
  source: SeoDailySnapshotSource;
  recordedBy: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface SeoDailySnapshotInput {
  date: string;
  seoScore: number;
  keywordScore: number;
  metaScore: number;
  schemaScore: number;
  sitemapScore: number;
  googleTraffic: number;
  totalViews: number;
  source: SeoDailySnapshotSource;
}

export interface DailyTrendChartPoint {
  date: string;
  label: string;
  seoScore: number;
  keywordScore: number | null;
  metaScore: number | null;
  schemaScore: number | null;
  sitemapScore: number | null;
  googleTraffic: number | null;
  totalViews: number | null;
  source: 'auto' | 'manual' | 'audit-snapshot';
  isPersistedDaily: boolean;
}

const COLLECTION_PATH = 'seoDailySnapshots';
const DATE_KEY_RE = /^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;

export function isValidDateKey(value: string): boolean {
  return DATE_KEY_RE.test(value);
}

export function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  const nd = String(dt.getDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function formatShortDateLabel(dateKey: string): string {
  if (!isValidDateKey(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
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

export async function fetchLiveTrafficTotals(): Promise<{
  googleTraffic: number;
  totalViews: number;
}> {
  const stats = await fetchArticleStats();
  let googleTraffic = 0;
  let totalViews = 0;
  for (const row of stats) {
    const g = Number(row.sourceGoogle ?? 0);
    const v = Number(row.views ?? 0);
    if (Number.isFinite(g) && g > 0) googleTraffic += g;
    if (Number.isFinite(v) && v > 0) totalViews += v;
  }
  return {
    googleTraffic: clampInt(googleTraffic, 100000000),
    totalViews: clampInt(totalViews, 1000000000),
  };
}

export async function fetchSeoDailySnapshots(maxItems = 60): Promise<SeoDailySnapshot[]> {
  if (!auth.currentUser?.uid) return [];
  const boundedLimit = Math.max(1, Math.min(120, Math.round(maxItems)));
  try {
    const q = query(
      collection(db, COLLECTION_PATH),
      orderBy('date', 'desc'),
      limit(boundedLimit)
    );
    const snap = await getDocs(q);
    const items: SeoDailySnapshot[] = snap.docs
      .map((docSnap) => {
        const data = docSnap.data() as Record<string, unknown>;
        const date =
          typeof data.date === 'string' && isValidDateKey(data.date)
            ? data.date
            : docSnap.id;
        const source: SeoDailySnapshotSource = data.source === 'manual' ? 'manual' : 'auto';
        return {
          id: typeof data.id === 'string' ? data.id : docSnap.id,
          date,
          seoScore: clampScore(Number(data.seoScore ?? 0)),
          keywordScore: clampScore(Number(data.keywordScore ?? 0)),
          metaScore: clampScore(Number(data.metaScore ?? 0)),
          schemaScore: clampScore(Number(data.schemaScore ?? 0)),
          sitemapScore: clampScore(Number(data.sitemapScore ?? 0)),
          googleTraffic: clampInt(Number(data.googleTraffic ?? 0), 100000000),
          totalViews: clampInt(Number(data.totalViews ?? 0), 1000000000),
          source,
          recordedBy: typeof data.recordedBy === 'string' ? data.recordedBy : '',
          createdAtIso: normalizeIso(data.createdAt),
          updatedAtIso: normalizeIso(data.updatedAt),
        };
      })
      .filter((item) => isValidDateKey(item.date));

    return items.sort((a, b) => a.date.localeCompare(b.date));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, COLLECTION_PATH);
  }
}

export async function upsertSeoDailySnapshot(
  input: SeoDailySnapshotInput
): Promise<SeoDailySnapshot> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Sign in with an editor or admin account to save daily SEO snapshots.');
  }
  const dateKey = input.date.trim();
  if (!isValidDateKey(dateKey)) {
    throw new Error('Please choose a valid date (YYYY-MM-DD).');
  }

  const fields = {
    seoScore: clampScore(input.seoScore),
    keywordScore: clampScore(input.keywordScore),
    metaScore: clampScore(input.metaScore),
    schemaScore: clampScore(input.schemaScore),
    sitemapScore: clampScore(input.sitemapScore),
    googleTraffic: clampInt(input.googleTraffic, 100000000),
    totalViews: clampInt(input.totalViews, 1000000000),
    source: (input.source === 'manual' ? 'manual' : 'auto') as SeoDailySnapshotSource,
    recordedBy: uid,
  };

  const docRef = doc(db, COLLECTION_PATH, dateKey);
  const nowIso = new Date().toISOString();
  let createdAtIso = nowIso;

  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      createdAtIso = normalizeIso(existing.data()?.createdAt);
      await updateDoc(docRef, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        id: dateKey,
        date: dateKey,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_PATH}/${dateKey}`);
  }

  return {
    id: dateKey,
    date: dateKey,
    ...fields,
    createdAtIso,
    updatedAtIso: nowIso,
  };
}

export async function deleteSeoDailySnapshot(dateKey: string): Promise<void> {
  if (!isValidDateKey(dateKey)) return;
  try {
    await deleteDoc(doc(db, COLLECTION_PATH, dateKey));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_PATH}/${dateKey}`);
  }
}

export function buildDailyTrendSeries(
  dailySnapshots: SeoDailySnapshot[],
  auditSnapshots: SeoAuditSnapshot[],
  days = 30
): DailyTrendChartPoint[] {
  const safeDays = Math.max(1, Math.min(90, Math.round(days)));
  const todayKey = getTodayDateKey();
  const cutoffKey = shiftDateKey(todayKey, -(safeDays - 1));

  const byDate = new Map<string, DailyTrendChartPoint>();

  // 1) Merge real audit snapshots first (keep the latest snapshot per calendar day)
  for (const snap of auditSnapshots) {
    const dt = new Date(snap.createdAtIso);
    if (Number.isNaN(dt.getTime())) continue;
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
      dt.getDate()
    ).padStart(2, '0')}`;
    if (!isValidDateKey(key) || key < cutoffKey || key > todayKey) continue;
    byDate.set(key, {
      date: key,
      label: formatShortDateLabel(key),
      seoScore: clampScore(snap.gradeScore),
      keywordScore: clampScore(snap.keywordScore),
      metaScore: clampScore(snap.metaScore),
      schemaScore: null,
      sitemapScore: clampScore(snap.linksScore),
      googleTraffic: null,
      totalViews: null,
      source: 'audit-snapshot',
      isPersistedDaily: false,
    });
  }

  // 2) Overlay real daily snapshots (preferred whenever both exist for a date)
  for (const snap of dailySnapshots) {
    if (!isValidDateKey(snap.date) || snap.date < cutoffKey || snap.date > todayKey) continue;
    byDate.set(snap.date, {
      date: snap.date,
      label: formatShortDateLabel(snap.date),
      seoScore: snap.seoScore,
      keywordScore: snap.keywordScore,
      metaScore: snap.metaScore,
      schemaScore: snap.schemaScore,
      sitemapScore: snap.sitemapScore,
      googleTraffic: snap.googleTraffic,
      totalViews: snap.totalViews,
      source: snap.source,
      isPersistedDaily: true,
    });
  }

  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function escapeCsvCell(value: string | number | null): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportDailyTrendsCsv(points: DailyTrendChartPoint[], days: number): void {
  const header = [
    'Date',
    'Overall SEO Score',
    'Keyword Density Score',
    'Meta Tags Score',
    'Schema Score',
    'Sitemaps Score',
    'Organic Google Traffic',
    'Total Site Views',
    'Source',
  ];
  const rows = points.map((p) =>
    [
      p.date,
      p.seoScore,
      p.keywordScore,
      p.metaScore,
      p.schemaScore,
      p.sitemapScore,
      p.googleTraffic,
      p.totalViews,
      p.source,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  const csv = [header.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `softlifepicks-seo-trend-${days}d-${getTodayDateKey()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
