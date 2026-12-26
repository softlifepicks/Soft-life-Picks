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
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type { SeoAuditReport, SeoLetterGrade } from './seoHealthAudit';

export type SeoSnapshotSource = 'auto' | 'manual' | 'autofix';

export interface SeoAuditSnapshot {
  id: string;
  grade: SeoLetterGrade;
  gradeScore: number;
  auditScore: number;
  linksScore: number;
  metaScore: number;
  keywordScore: number;
  brokenLinks: number;
  missingMeta: number;
  altCoveragePct: number;
  errorCount: number;
  warningCount: number;
  checkedArticles: number;
  source: SeoSnapshotSource;
  recordedBy: string;
  createdAtIso: string;
}

const VALID_GRADES = new Set<SeoLetterGrade>([
  'A+',
  'A',
  'A-',
  'B+',
  'B',
  'B-',
  'C+',
  'C',
  'C-',
  'D',
  'F',
]);

const COLLECTION_PATH = 'seoAuditSnapshots';

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function clampCount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100000, Math.round(value)));
}

function buildSnapshotId(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/[^0-9]/g, '');
  const rand = Math.random().toString(36).slice(2, 8);
  return `seo-${datePart}-${Date.now().toString(36)}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function normalizeIso(raw: unknown): string {
  if (raw instanceof Timestamp) {
    return raw.toDate().toISOString();
  }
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
    if (dt instanceof Date && !Number.isNaN(dt.getTime())) {
      return dt.toISOString();
    }
  }
  return new Date().toISOString();
}

export async function fetchSeoAuditSnapshots(maxItems = 60): Promise<SeoAuditSnapshot[]> {
  if (!auth.currentUser?.uid) return [];
  const boundedLimit = Math.max(1, Math.min(120, Math.round(maxItems)));
  try {
    const q = query(
      collection(db, COLLECTION_PATH),
      orderBy('createdAt', 'desc'),
      limit(boundedLimit)
    );
    const snap = await getDocs(q);
    const items: SeoAuditSnapshot[] = snap.docs.map((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      const rawGrade = typeof data.grade === 'string' ? (data.grade as SeoLetterGrade) : 'F';
      const grade: SeoLetterGrade = VALID_GRADES.has(rawGrade) ? rawGrade : 'F';
      const rawSource = typeof data.source === 'string' ? data.source : 'manual';
      const source: SeoSnapshotSource =
        rawSource === 'auto' || rawSource === 'autofix' ? rawSource : 'manual';
      return {
        id: typeof data.id === 'string' ? data.id : docSnap.id,
        grade,
        gradeScore: clampScore(Number(data.gradeScore ?? 0)),
        auditScore: clampScore(Number(data.auditScore ?? 0)),
        linksScore: clampScore(Number(data.linksScore ?? 0)),
        metaScore: clampScore(Number(data.metaScore ?? 0)),
        keywordScore: clampScore(Number(data.keywordScore ?? 0)),
        brokenLinks: clampCount(Number(data.brokenLinks ?? 0)),
        missingMeta: clampCount(Number(data.missingMeta ?? 0)),
        altCoveragePct: clampScore(Number(data.altCoveragePct ?? 0)),
        errorCount: clampCount(Number(data.errorCount ?? 0)),
        warningCount: clampCount(Number(data.warningCount ?? 0)),
        checkedArticles: clampCount(Number(data.checkedArticles ?? 0)),
        source,
        recordedBy: typeof data.recordedBy === 'string' ? data.recordedBy : '',
        createdAtIso: normalizeIso(data.createdAt),
      };
    });

    // Return chronologically (oldest -> newest) for chart rendering
    return items.sort(
      (a, b) => new Date(a.createdAtIso).getTime() - new Date(b.createdAtIso).getTime()
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, COLLECTION_PATH);
  }
}

export async function saveSeoAuditSnapshot(
  report: SeoAuditReport,
  source: SeoSnapshotSource = 'manual'
): Promise<SeoAuditSnapshot> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Sign in with an editor or admin account to record SEO grade snapshots.');
  }

  const id = buildSnapshotId();
  const safeGrade: SeoLetterGrade = VALID_GRADES.has(report.gradeSummary.grade)
    ? report.gradeSummary.grade
    : 'F';
  const safeSource: SeoSnapshotSource =
    source === 'auto' || source === 'autofix' ? source : 'manual';

  const errorCount = report.issues.filter((i) => i.severity === 'error').length;
  const warningCount = report.issues.filter((i) => i.severity === 'warning').length;

  const payload = {
    id,
    grade: safeGrade,
    gradeScore: clampScore(report.gradeSummary.score),
    auditScore: clampScore(report.score),
    linksScore: clampScore(report.gradeSummary.breakdown.links.score),
    metaScore: clampScore(report.gradeSummary.breakdown.metaDescriptions.score),
    keywordScore: clampScore(report.gradeSummary.breakdown.keywordDensity.score),
    brokenLinks: clampCount(report.links.brokenLinks),
    missingMeta: clampCount(report.gradeSummary.missingMetaDescriptions),
    altCoveragePct: clampScore(report.altText.coveragePct),
    errorCount: clampCount(errorCount),
    warningCount: clampCount(warningCount),
    checkedArticles: clampCount(report.readability.checkedArticles),
    source: safeSource,
    recordedBy: uid,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, COLLECTION_PATH, id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${COLLECTION_PATH}/${id}`);
  }

  return {
    id,
    grade: payload.grade,
    gradeScore: payload.gradeScore,
    auditScore: payload.auditScore,
    linksScore: payload.linksScore,
    metaScore: payload.metaScore,
    keywordScore: payload.keywordScore,
    brokenLinks: payload.brokenLinks,
    missingMeta: payload.missingMeta,
    altCoveragePct: payload.altCoveragePct,
    errorCount: payload.errorCount,
    warningCount: payload.warningCount,
    checkedArticles: payload.checkedArticles,
    source: payload.source,
    recordedBy: payload.recordedBy,
    createdAtIso: new Date().toISOString(),
  };
}

export async function deleteSeoAuditSnapshot(snapshotId: string): Promise<void> {
  if (!snapshotId || !/^[a-zA-Z0-9_-]{1,128}$/.test(snapshotId)) return;
  try {
    await deleteDoc(doc(db, COLLECTION_PATH, snapshotId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_PATH}/${snapshotId}`);
  }
}
