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
import type { SeoAuditSnapshot } from './seoGradeHistory';

export type SeoTrendSource = 'manual' | 'csv' | 'site-stats';

export interface SeoMonthlyTrend {
  id: string; // YYYY-MM
  month: string; // YYYY-MM
  organicClicks: number;
  impressions: number;
  avgPosition: number; // 0 if unknown, 1-100 otherwise (lower is better)
  top3Keywords: number;
  top10Keywords: number;
  top50Keywords: number;
  ctr: number; // 0-100 %
  notes: string;
  source: SeoTrendSource;
  recordedBy: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface SeoMonthlyTrendInput {
  month: string;
  organicClicks: number;
  impressions: number;
  avgPosition: number;
  top3Keywords: number;
  top10Keywords: number;
  top50Keywords: number;
  ctr?: number;
  notes?: string;
  source?: SeoTrendSource;
}

export interface MonthlyAuditTrendPoint {
  month: string;
  label: string;
  gradeScore: number;
  keywordScore: number;
  metaScore: number;
  linksScore: number;
  snapshotCount: number;
}

const COLLECTION_PATH = 'seoMonthlyTrends';
const MONTH_REGEX = /^[0-9]{4}-(0[1-9]|1[0-2])$/;

export function isValidMonthKey(value: string): boolean {
  return MONTH_REGEX.test((value || '').trim());
}

export function getCurrentMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatMonthLabel(monthKey: string): string {
  if (!isValidMonthKey(monthKey)) return monthKey;
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y, m - 1, 1);
  return dt.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
}

function clampInt(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, Math.round(value)));
}

function clampFloat(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, Math.round(value * 100) / 100));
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

export async function fetchSeoMonthlyTrends(maxItems = 60): Promise<SeoMonthlyTrend[]> {
  if (!auth.currentUser?.uid) return [];
  const boundedLimit = Math.max(1, Math.min(120, Math.round(maxItems)));
  try {
    const q = query(
      collection(db, COLLECTION_PATH),
      orderBy('month', 'desc'),
      limit(boundedLimit)
    );
    const snap = await getDocs(q);
    const items: SeoMonthlyTrend[] = snap.docs.map((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const rawMonth = typeof d.month === 'string' && isValidMonthKey(d.month) ? d.month : docSnap.id;
      const rawSource = typeof d.source === 'string' ? d.source : 'manual';
      const source: SeoTrendSource =
        rawSource === 'csv' || rawSource === 'site-stats' ? rawSource : 'manual';
      return {
        id: typeof d.id === 'string' ? d.id : rawMonth,
        month: rawMonth,
        organicClicks: clampInt(Number(d.organicClicks ?? 0), 100000000),
        impressions: clampInt(Number(d.impressions ?? 0), 1000000000),
        avgPosition: clampFloat(Number(d.avgPosition ?? 0), 100),
        top3Keywords: clampInt(Number(d.top3Keywords ?? 0), 100000),
        top10Keywords: clampInt(Number(d.top10Keywords ?? 0), 100000),
        top50Keywords: clampInt(Number(d.top50Keywords ?? 0), 100000),
        ctr: clampFloat(Number(d.ctr ?? 0), 100),
        notes: typeof d.notes === 'string' ? d.notes.slice(0, 400) : '',
        source,
        recordedBy: typeof d.recordedBy === 'string' ? d.recordedBy : '',
        createdAtIso: normalizeIso(d.createdAt),
        updatedAtIso: normalizeIso(d.updatedAt),
      };
    });
    return items.sort((a, b) => a.month.localeCompare(b.month));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, COLLECTION_PATH);
  }
}

export async function upsertSeoMonthlyTrend(
  input: SeoMonthlyTrendInput
): Promise<SeoMonthlyTrend> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Sign in with an editor or admin account to save monthly SEO trends.');
  }

  const month = (input.month || '').trim();
  if (!isValidMonthKey(month)) {
    throw new Error('Month must use YYYY-MM format (for example, 2026-12).');
  }

  const organicClicks = clampInt(input.organicClicks, 100000000);
  const impressions = clampInt(input.impressions, 1000000000);
  const avgPosition = clampFloat(input.avgPosition, 100);
  const top3Keywords = clampInt(input.top3Keywords, 100000);
  const top10Keywords = Math.max(top3Keywords, clampInt(input.top10Keywords, 100000));
  const top50Keywords = Math.max(top10Keywords, clampInt(input.top50Keywords, 100000));
  const computedCtr =
    typeof input.ctr === 'number' && Number.isFinite(input.ctr)
      ? clampFloat(input.ctr, 100)
      : impressions > 0
      ? clampFloat((organicClicks / impressions) * 100, 100)
      : 0;
  const notes = (input.notes || '').trim().slice(0, 400);
  const source: SeoTrendSource =
    input.source === 'csv' || input.source === 'site-stats' ? input.source : 'manual';

  const ref = doc(db, COLLECTION_PATH, month);

  try {
    const existingSnap = await getDoc(ref);
    const payload = {
      id: month,
      month,
      organicClicks,
      impressions,
      avgPosition,
      top3Keywords,
      top10Keywords,
      top50Keywords,
      ctr: computedCtr,
      ...(notes ? { notes } : {}),
      source,
      recordedBy: uid,
      createdAt: existingSnap.exists() ? existingSnap.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_PATH}/${month}`);
  }

  const nowIso = new Date().toISOString();
  return {
    id: month,
    month,
    organicClicks,
    impressions,
    avgPosition,
    top3Keywords,
    top10Keywords,
    top50Keywords,
    ctr: computedCtr,
    notes,
    source,
    recordedBy: uid,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
}

export async function deleteSeoMonthlyTrend(monthKey: string): Promise<void> {
  if (!isValidMonthKey(monthKey)) return;
  try {
    await deleteDoc(doc(db, COLLECTION_PATH, monthKey));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_PATH}/${monthKey}`);
  }
}

export function buildMonthlyAuditSeries(snapshots: SeoAuditSnapshot[]): MonthlyAuditTrendPoint[] {
  const byMonth = new Map<
    string,
    {
      gradeSum: number;
      keywordSum: number;
      metaSum: number;
      linksSum: number;
      count: number;
    }
  >();

  for (const snap of snapshots) {
    const monthKey = (snap.createdAtIso || '').slice(0, 7);
    if (!isValidMonthKey(monthKey)) continue;
    const entry = byMonth.get(monthKey) || {
      gradeSum: 0,
      keywordSum: 0,
      metaSum: 0,
      linksSum: 0,
      count: 0,
    };
    entry.gradeSum += snap.gradeScore;
    entry.keywordSum += snap.keywordScore;
    entry.metaSum += snap.metaScore;
    entry.linksSum += snap.linksScore;
    entry.count += 1;
    byMonth.set(monthKey, entry);
  }

  return Array.from(byMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, s]) => ({
      month,
      label: formatMonthLabel(month),
      gradeScore: Math.round(s.gradeSum / s.count),
      keywordScore: Math.round(s.keywordSum / s.count),
      metaScore: Math.round(s.metaSum / s.count),
      linksScore: Math.round(s.linksSum / s.count),
      snapshotCount: s.count,
    }));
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

function normalizeMonthInput(raw: string): string {
  const clean = (raw || '').trim();
  if (isValidMonthKey(clean)) return clean;
  // Support YYYY-MM-DD
  if (/^[0-9]{4}-(0[1-9]|1[0-2])-[0-9]{2}$/.test(clean)) return clean.slice(0, 7);
  // Support MM/YYYY
  const slashMatch = /^([0-9]{1,2})\/([0-9]{4})$/.exec(clean);
  if (slashMatch) {
    const mm = slashMatch[1].padStart(2, '0');
    const cand = `${slashMatch[2]}-${mm}`;
    return isValidMonthKey(cand) ? cand : '';
  }
  const dt = new Date(clean);
  if (!Number.isNaN(dt.getTime())) {
    const cand = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    return isValidMonthKey(cand) ? cand : '';
  }
  return '';
}

function toNumberClean(raw?: string): number {
  const cleaned = (raw || '').replace(/[%,$\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function parseMonthlyTrendsCsv(rawCsv: string): {
  entries: SeoMonthlyTrendInput[];
  skippedRows: number;
} {
  const lines = (rawCsv || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return { entries: [], skippedRows: 0 };

  const headers = splitCsvRow(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const findIdx = (names: string[]) =>
    headers.findIndex((h) => names.some((n) => h === n || h.includes(n)));

  const monthIdx = findIdx(['month', 'date', 'period']);
  const clicksIdx = findIdx(['organicclicks', 'clicks', 'traffic', 'visits']);
  const impIdx = findIdx(['impressions', 'impr']);
  const posIdx = findIdx(['avgposition', 'position', 'avgrank', 'rank']);
  const top3Idx = findIdx(['top3']);
  const top10Idx = findIdx(['top10']);
  const top50Idx = findIdx(['top50']);
  const ctrIdx = findIdx(['ctr']);
  const notesIdx = findIdx(['notes', 'note']);

  if (monthIdx === -1) return { entries: [], skippedRows: lines.length - 1 };

  const entries: SeoMonthlyTrendInput[] = [];
  let skippedRows = 0;

  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvRow(lines[i]);
    const month = normalizeMonthInput(cols[monthIdx] || '');
    if (!month) {
      skippedRows += 1;
      continue;
    }
    const organicClicks = clicksIdx >= 0 ? toNumberClean(cols[clicksIdx]) : 0;
    const impressions = impIdx >= 0 ? toNumberClean(cols[impIdx]) : 0;
    const avgPosition = posIdx >= 0 ? toNumberClean(cols[posIdx]) : 0;
    const top3Keywords = top3Idx >= 0 ? toNumberClean(cols[top3Idx]) : 0;
    const top10Keywords = top10Idx >= 0 ? toNumberClean(cols[top10Idx]) : 0;
    const top50Keywords = top50Idx >= 0 ? toNumberClean(cols[top50Idx]) : 0;
    const ctr = ctrIdx >= 0 && cols[ctrIdx] ? toNumberClean(cols[ctrIdx]) : undefined;
    const notes = notesIdx >= 0 ? (cols[notesIdx] || '').slice(0, 400) : '';

    entries.push({
      month,
      organicClicks,
      impressions,
      avgPosition,
      top3Keywords,
      top10Keywords,
      top50Keywords,
      ctr,
      notes,
      source: 'csv',
    });
  }

  return { entries, skippedRows };
}

export function exportSeoMonthlyTrendsCsv(trends: SeoMonthlyTrend[]): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const header = [
    'month',
    'organic_clicks',
    'impressions',
    'avg_position',
    'top3_keywords',
    'top10_keywords',
    'top50_keywords',
    'ctr_pct',
    'source',
    'notes',
  ].join(',');
  const rows = trends.map((t) =>
    [
      esc(t.month),
      t.organicClicks,
      t.impressions,
      t.avgPosition,
      t.top3Keywords,
      t.top10Keywords,
      t.top50Keywords,
      t.ctr,
      esc(t.source),
      esc(t.notes || ''),
    ].join(',')
  );
  return [header, ...rows].join('\n');
}
