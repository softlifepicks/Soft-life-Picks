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
import { parseFocusKeywords } from './seoAdvancedTools';
import {
  classifyRankingComparison,
  type SeoCompetitorRanking,
} from './seoCompetitorTracker';
import { estimateKeywordMetrics } from './seoKeywordEstimator';
import type { Article } from '../types/cms';

export type KeywordGapIntent = 'Commercial' | 'Transactional' | 'Informational';
export type KeywordGapPriority = 'High' | 'Medium' | 'Low';
export type KeywordGapStatus = 'saved' | 'planned' | 'assigned' | 'dismissed';
export type KeywordGapSource = 'ai' | 'competitor' | 'manual';

export interface SeoKeywordGap {
  id: string;
  keyword: string;
  category: string;
  intent: KeywordGapIntent;
  priority: KeywordGapPriority;
  suggestedFormat: string;
  suggestedTitle: string;
  rationale: string;
  status: KeywordGapStatus;
  source: KeywordGapSource;
  difficulty: number;
  opportunityScore: number;
  volumeLabel: string;
  assignedArticleId?: string;
  assignedArticleTitle?: string;
  recordedBy: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface SeoKeywordGapInput {
  id?: string;
  keyword: string;
  category: string;
  intent: KeywordGapIntent;
  priority: KeywordGapPriority;
  suggestedFormat: string;
  suggestedTitle: string;
  rationale: string;
  status?: KeywordGapStatus;
  source: KeywordGapSource;
  difficulty: number;
  opportunityScore: number;
  volumeLabel: string;
  assignedArticleId?: string;
  assignedArticleTitle?: string;
}

export interface RawAiKeywordGap {
  keyword: string;
  category: string;
  intent: KeywordGapIntent;
  priority: KeywordGapPriority;
  suggestedFormat: string;
  suggestedTitle: string;
  rationale: string;
}

export interface EnrichedKeywordGapCandidate extends RawAiKeywordGap {
  difficulty: number;
  difficultyLabel: string;
  volumeMin: number;
  volumeMax: number;
  volumeMid: number;
  volumeLabel: string;
  opportunityScore: number;
  source: 'ai' | 'competitor';
  competitorHint?: string;
}

export interface AiKeywordGapResponse {
  summary: string;
  recommendations: RawAiKeywordGap[];
}

const COLLECTION_PATH = 'seoKeywordGaps';

export function makeKeywordGapId(keyword: string): string {
  const slug = (keyword || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return `gap_${slug || Date.now().toString(36)}`;
}

function clampScore(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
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

function normalizeIntent(raw: unknown): KeywordGapIntent {
  if (raw === 'Transactional' || raw === 'Informational') return raw;
  return 'Commercial';
}

function normalizePriority(raw: unknown): KeywordGapPriority {
  if (raw === 'High' || raw === 'Low') return raw;
  return 'Medium';
}

function normalizeStatus(raw: unknown): KeywordGapStatus {
  if (raw === 'planned' || raw === 'assigned' || raw === 'dismissed') return raw;
  return 'saved';
}

function normalizeSource(raw: unknown): KeywordGapSource {
  if (raw === 'competitor' || raw === 'manual') return raw;
  return 'ai';
}

export async function fetchSeoKeywordGaps(maxItems = 120): Promise<SeoKeywordGap[]> {
  if (!auth.currentUser?.uid) return [];
  const bounded = Math.max(1, Math.min(200, Math.round(maxItems)));
  try {
    const q = query(
      collection(db, COLLECTION_PATH),
      orderBy('updatedAt', 'desc'),
      limit(bounded)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      return {
        id: typeof d.id === 'string' ? d.id : docSnap.id,
        keyword: typeof d.keyword === 'string' ? d.keyword : '',
        category: typeof d.category === 'string' ? d.category : 'Lifestyle',
        intent: normalizeIntent(d.intent),
        priority: normalizePriority(d.priority),
        suggestedFormat:
          typeof d.suggestedFormat === 'string' ? d.suggestedFormat : 'Product Review',
        suggestedTitle: typeof d.suggestedTitle === 'string' ? d.suggestedTitle : '',
        rationale: typeof d.rationale === 'string' ? d.rationale : '',
        status: normalizeStatus(d.status),
        source: normalizeSource(d.source),
        difficulty: clampScore(Number(d.difficulty ?? 0)),
        opportunityScore: clampScore(Number(d.opportunityScore ?? 0)),
        volumeLabel: typeof d.volumeLabel === 'string' ? d.volumeLabel : '',
        assignedArticleId:
          typeof d.assignedArticleId === 'string' ? d.assignedArticleId : undefined,
        assignedArticleTitle:
          typeof d.assignedArticleTitle === 'string' ? d.assignedArticleTitle : undefined,
        recordedBy: typeof d.recordedBy === 'string' ? d.recordedBy : '',
        createdAtIso: normalizeIso(d.createdAt),
        updatedAtIso: normalizeIso(d.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, COLLECTION_PATH);
  }
}

export async function saveSeoKeywordGap(input: SeoKeywordGapInput): Promise<SeoKeywordGap> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Sign in with an editor or admin account to save keyword gaps.');
  }

  const keyword = (input.keyword || '').trim().toLowerCase().slice(0, 160);
  if (keyword.length < 2) {
    throw new Error('Keyword must be at least 2 characters.');
  }

  const id = (input.id || makeKeywordGapId(keyword))
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 128);
  const category = (input.category || 'Lifestyle').trim().slice(0, 80) || 'Lifestyle';
  const intent = normalizeIntent(input.intent);
  const priority = normalizePriority(input.priority);
  const suggestedFormat =
    (input.suggestedFormat || 'Product Review').trim().slice(0, 80) || 'Product Review';
  const suggestedTitle = (input.suggestedTitle || keyword).trim().slice(0, 200) || keyword;
  const rationale =
    (input.rationale || 'High-potential untargeted feminine lifestyle keyword.')
      .trim()
      .slice(0, 400) || 'High-potential untargeted feminine lifestyle keyword.';
  const status = normalizeStatus(input.status || 'saved');
  const source = normalizeSource(input.source);
  const difficulty = clampScore(input.difficulty);
  const opportunityScore = clampScore(input.opportunityScore);
  const volumeLabel = (input.volumeLabel || '').trim().slice(0, 60);
  const assignedArticleId = input.assignedArticleId
    ? input.assignedArticleId.trim().slice(0, 128)
    : undefined;
  const assignedArticleTitle = input.assignedArticleTitle
    ? input.assignedArticleTitle.trim().slice(0, 240)
    : undefined;

  const ref = doc(db, COLLECTION_PATH, id);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const updatePayload: Record<string, unknown> = {
        status,
        priority,
        recordedBy: uid,
        updatedAt: serverTimestamp(),
      };
      if (assignedArticleId !== undefined) updatePayload.assignedArticleId = assignedArticleId;
      if (assignedArticleTitle !== undefined)
        updatePayload.assignedArticleTitle = assignedArticleTitle;
      await updateDoc(ref, updatePayload);
    } else {
      const createPayload: Record<string, unknown> = {
        id,
        keyword,
        category,
        intent,
        priority,
        suggestedFormat,
        suggestedTitle,
        rationale,
        status,
        source,
        difficulty,
        opportunityScore,
        volumeLabel,
        recordedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (assignedArticleId) createPayload.assignedArticleId = assignedArticleId;
      if (assignedArticleTitle) createPayload.assignedArticleTitle = assignedArticleTitle;
      await setDoc(ref, createPayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${COLLECTION_PATH}/${id}`);
  }

  const nowIso = new Date().toISOString();
  return {
    id,
    keyword,
    category,
    intent,
    priority,
    suggestedFormat,
    suggestedTitle,
    rationale,
    status,
    source,
    difficulty,
    opportunityScore,
    volumeLabel,
    assignedArticleId,
    assignedArticleTitle,
    recordedBy: uid,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
}

export async function updateSeoKeywordGapStatus(
  id: string,
  status: KeywordGapStatus,
  extra?: { assignedArticleId?: string; assignedArticleTitle?: string; priority?: KeywordGapPriority }
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Sign in with an editor or admin account to update keyword gaps.');
  }
  const ref = doc(db, COLLECTION_PATH, id);
  const payload: Record<string, unknown> = {
    status,
    recordedBy: uid,
    updatedAt: serverTimestamp(),
  };
  if (extra?.priority) payload.priority = extra.priority;
  if (extra?.assignedArticleId !== undefined) {
    payload.assignedArticleId = extra.assignedArticleId.slice(0, 128);
  }
  if (extra?.assignedArticleTitle !== undefined) {
    payload.assignedArticleTitle = extra.assignedArticleTitle.slice(0, 240);
  }
  try {
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_PATH}/${id}`);
  }
}

export async function deleteSeoKeywordGap(id: string): Promise<void> {
  if (!id) return;
  try {
    await deleteDoc(doc(db, COLLECTION_PATH, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_PATH}/${id}`);
  }
}

export function extractCompetitorKeywordGaps(
  rankings: SeoCompetitorRanking[],
  articles: Article[]
): EnrichedKeywordGapCandidate[] {
  const targeted = new Set<string>();
  for (const art of articles) {
    if (art.status !== 'published') continue;
    for (const kw of parseFocusKeywords(art.focusKeywords)) {
      targeted.add(kw.toLowerCase());
    }
  }

  const byKeyword = new Map<string, SeoCompetitorRanking>();
  for (const row of rankings) {
    const outcome = classifyRankingComparison(row.ourPosition, row.competitorPosition);
    if (outcome !== 'gap' && outcome !== 'losing') continue;
    const key = row.keyword.trim().toLowerCase();
    if (!key) continue;
    // Prefer content gaps where competitor ranks higher (lower number)
    const prev = byKeyword.get(key);
    if (
      !prev ||
      (prev.ourPosition > 0 && row.ourPosition === 0) ||
      (row.competitorPosition > 0 &&
        (prev.competitorPosition === 0 || row.competitorPosition < prev.competitorPosition))
    ) {
      byKeyword.set(key, row);
    }
  }

  const results: EnrichedKeywordGapCandidate[] = [];
  for (const [kw, row] of byKeyword.entries()) {
    const est = estimateKeywordMetrics(kw, articles);
    const isUntargeted = !targeted.has(kw);
    const volumeLabel =
      row.monthlyVolume > 0
        ? `${row.monthlyVolume.toLocaleString()}/mo (logged)`
        : est?.volumeLabel || '—';
    const intent: KeywordGapIntent =
      est?.intent === 'Transactional' || est?.intent === 'Informational'
        ? est.intent
        : 'Commercial';
    results.push({
      keyword: kw,
      category: 'Lifestyle',
      intent,
      priority: row.ourPosition === 0 ? 'High' : 'Medium',
      suggestedFormat: isUntargeted ? 'New Product Review' : 'Content Refresh',
      suggestedTitle: `Complete Guide: ${kw.replace(/\b\w/g, (c) => c.toUpperCase())}`,
      rationale:
        row.ourPosition === 0
          ? `${row.competitorName} ranks #${row.competitorPosition} for this term while SoftLifePicks is not currently ranking.`
          : `${row.competitorName} outranks SoftLifePicks (#${row.competitorPosition} vs. #${row.ourPosition}).`,
      difficulty: est?.difficulty ?? 45,
      difficultyLabel: est?.difficultyLabel ?? 'Moderate',
      volumeMin: row.monthlyVolume > 0 ? row.monthlyVolume : est?.volumeMin ?? 0,
      volumeMax: row.monthlyVolume > 0 ? row.monthlyVolume : est?.volumeMax ?? 0,
      volumeMid: row.monthlyVolume > 0 ? row.monthlyVolume : est?.volumeMid ?? 0,
      volumeLabel,
      opportunityScore: est?.opportunityScore ?? 72,
      source: 'competitor',
      competitorHint: `${row.competitorName} (#${row.competitorPosition})`,
    });
  }

  return results.sort((a, b) => b.opportunityScore - a.opportunityScore);
}

export async function runAiKeywordGapScan(params: {
  existingKeywords: string[];
  existingTitles: string[];
  categories: string[];
  competitorDomains: string[];
  excludedKeywords: string[];
  focusPillar?: string;
  seedTopic?: string;
  count?: number;
}): Promise<AiKeywordGapResponse> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error('Sign in with an editor or admin account to run keyword gap analysis.');
  }

  const resp = await fetch('/api/seo/keyword-gap', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });

  const contentType = resp.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      'The keyword gap analysis server route is not reachable on this host. Run this tool from the full-stack server environment with GEMINI_API_KEY configured.'
    );
  }

  const data = (await resp.json()) as {
    summary?: string;
    recommendations?: RawAiKeywordGap[];
    error?: string;
  };

  if (!resp.ok || !Array.isArray(data.recommendations)) {
    throw new Error(data.error || `Keyword gap analysis failed (HTTP ${resp.status}).`);
  }

  return {
    summary: data.summary || '',
    recommendations: data.recommendations,
  };
}

export function exportKeywordGapsCsv(
  rows: Array<{
    keyword: string;
    category: string;
    intent: string;
    priority: string;
    suggestedFormat: string;
    suggestedTitle: string;
    difficulty: number;
    opportunityScore: number;
    volumeLabel: string;
    source: string;
    status?: string;
    rationale: string;
  }>
): void {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const headers = [
    'Keyword',
    'Category',
    'Intent',
    'Priority',
    'Suggested Format',
    'Suggested Title',
    'Est. Difficulty',
    'Opportunity Score',
    'Est. Monthly Volume',
    'Source',
    'Status',
    'Rationale',
  ];
  const lines = [
    headers.map(esc).join(','),
    ...rows.map((r) =>
      [
        r.keyword,
        r.category,
        r.intent,
        r.priority,
        r.suggestedFormat,
        r.suggestedTitle,
        r.difficulty,
        r.opportunityScore,
        r.volumeLabel,
        r.source,
        r.status || 'candidate',
        r.rationale,
      ]
        .map(esc)
        .join(',')
    ),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `softlifepicks-keyword-gaps-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
