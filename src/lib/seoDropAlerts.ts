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
import { isProductReviewArticle } from './articleKind';
import { scoreArticleQuickSeo } from './seoAdvancedTools';
import { formatMonthLabel, type SeoMonthlyTrend } from './seoMonthlyTrends';
import type { Article } from '../types/cms';

export type SeoAlertSeverity = 'critical' | 'warning';
export type SeoAlertMetricType = 'traffic' | 'impressions' | 'position' | 'keyword-tier' | 'seo-score';
export type SeoAlertStatus = 'active' | 'acknowledged' | 'resolved';

export interface SeoAlertConfig {
  id: 'default';
  trafficDropPct: number;
  rankDropPositions: number;
  top10DropCount: number;
  emailAlertsEnabled: boolean;
  recipientEmail: string;
  healthScoreThreshold: number;
  healthScoreEmailEnabled: boolean;
  editorEmails: string;
}

export interface SeoHealthPillarSummary {
  label: string;
  score: number;
  summary: string;
  detail: string;
}

export interface SeoHealthSnapshot {
  overallScore: number;
  pillars: SeoHealthPillarSummary[];
  lowestPillar: SeoHealthPillarSummary | null;
  isReady: boolean;
}

export interface SeoDropAlert {
  id: string;
  dedupeKey: string;
  severity: SeoAlertSeverity;
  metricType: SeoAlertMetricType;
  status: SeoAlertStatus;
  title: string;
  message: string;
  articleId: string;
  articleTitle: string;
  periodLabel: string;
  previousValue: number;
  currentValue: number;
  deltaLabel: string;
  emailSentAt: string;
  detectedBy: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface DetectedAlertCandidate {
  dedupeKey: string;
  severity: SeoAlertSeverity;
  metricType: SeoAlertMetricType;
  title: string;
  message: string;
  articleId?: string;
  articleTitle?: string;
  periodLabel?: string;
  previousValue: number;
  currentValue: number;
  deltaLabel: string;
}

const CONFIG_COLLECTION = 'seoAlertConfigs';
const ALERTS_COLLECTION = 'seoDropAlerts';
const BASELINE_STORAGE_KEY = 'slp_seo_review_alert_baselines_v1';

export const DEFAULT_ALERT_CONFIG: SeoAlertConfig = {
  id: 'default',
  trafficDropPct: 20,
  rankDropPositions: 3,
  top10DropCount: 1,
  emailAlertsEnabled: false,
  recipientEmail: '',
  healthScoreThreshold: 85,
  healthScoreEmailEnabled: true,
  editorEmails: '',
};

function makeAlertId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `alert-${Date.now().toString(36)}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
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

export async function fetchSeoAlertConfig(): Promise<SeoAlertConfig> {
  if (!auth.currentUser?.uid) return DEFAULT_ALERT_CONFIG;
  try {
    const snap = await getDoc(doc(db, CONFIG_COLLECTION, 'default'));
    if (!snap.exists()) {
      return {
        ...DEFAULT_ALERT_CONFIG,
        recipientEmail: auth.currentUser.email || '',
      };
    }
    const d = snap.data() as Record<string, unknown>;
    return {
      id: 'default',
      trafficDropPct: Math.max(5, Math.min(90, Number(d.trafficDropPct ?? 20))),
      rankDropPositions: Math.max(1, Math.min(50, Number(d.rankDropPositions ?? 3))),
      top10DropCount: Math.max(1, Math.min(100, Math.round(Number(d.top10DropCount ?? 1)))),
      emailAlertsEnabled: Boolean(d.emailAlertsEnabled),
      recipientEmail: typeof d.recipientEmail === 'string' ? d.recipientEmail : '',
      healthScoreThreshold: Math.max(
        1,
        Math.min(100, Math.round(Number(d.healthScoreThreshold ?? 85)))
      ),
      healthScoreEmailEnabled:
        typeof d.healthScoreEmailEnabled === 'boolean' ? d.healthScoreEmailEnabled : true,
      editorEmails: typeof d.editorEmails === 'string' ? d.editorEmails.slice(0, 600) : '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `${CONFIG_COLLECTION}/default`);
  }
}

export async function saveSeoAlertConfig(config: SeoAlertConfig): Promise<SeoAlertConfig> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in with an editor or admin account to save alert settings.');

  const safeEmail = (config.recipientEmail || '').trim().slice(0, 200);
  if (safeEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeEmail)) {
    throw new Error('Please enter a valid recipient email address.');
  }

  const rawEditorEmails = (config.editorEmails || '').trim().slice(0, 600);
  if (rawEditorEmails) {
    const parts = rawEditorEmails
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(part)) {
        throw new Error(`Invalid editor email address: "${part}". Separate multiple addresses with commas.`);
      }
    }
  }

  const normalized: SeoAlertConfig = {
    id: 'default',
    trafficDropPct: Math.max(5, Math.min(90, Number(config.trafficDropPct) || 20)),
    rankDropPositions: Math.max(1, Math.min(50, Number(config.rankDropPositions) || 3)),
    top10DropCount: Math.max(1, Math.min(100, Math.round(Number(config.top10DropCount) || 1))),
    emailAlertsEnabled: Boolean(config.emailAlertsEnabled),
    recipientEmail: safeEmail,
    healthScoreThreshold: Math.max(
      1,
      Math.min(100, Math.round(Number(config.healthScoreThreshold) || 85))
    ),
    healthScoreEmailEnabled: Boolean(config.healthScoreEmailEnabled),
    editorEmails: rawEditorEmails,
  };

  try {
    await setDoc(doc(db, CONFIG_COLLECTION, 'default'), {
      ...normalized,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${CONFIG_COLLECTION}/default`);
  }
  return normalized;
}

export async function fetchSeoDropAlerts(maxItems = 80): Promise<SeoDropAlert[]> {
  if (!auth.currentUser?.uid) return [];
  const bounded = Math.max(1, Math.min(150, Math.round(maxItems)));
  try {
    const q = query(
      collection(db, ALERTS_COLLECTION),
      orderBy('createdAt', 'desc'),
      limit(bounded)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const severity: SeoAlertSeverity = d.severity === 'critical' ? 'critical' : 'warning';
      const rawType = typeof d.metricType === 'string' ? d.metricType : 'traffic';
      const metricType: SeoAlertMetricType =
        rawType === 'impressions' ||
        rawType === 'position' ||
        rawType === 'keyword-tier' ||
        rawType === 'seo-score'
          ? rawType
          : 'traffic';
      const rawStatus = typeof d.status === 'string' ? d.status : 'active';
      const status: SeoAlertStatus =
        rawStatus === 'acknowledged' || rawStatus === 'resolved' ? rawStatus : 'active';

      return {
        id: typeof d.id === 'string' ? d.id : docSnap.id,
        dedupeKey: typeof d.dedupeKey === 'string' ? d.dedupeKey : docSnap.id,
        severity,
        metricType,
        status,
        title: typeof d.title === 'string' ? d.title : 'SEO Drop Alert',
        message: typeof d.message === 'string' ? d.message : '',
        articleId: typeof d.articleId === 'string' ? d.articleId : '',
        articleTitle: typeof d.articleTitle === 'string' ? d.articleTitle : '',
        periodLabel: typeof d.periodLabel === 'string' ? d.periodLabel : '',
        previousValue: Math.max(0, Number(d.previousValue ?? 0)),
        currentValue: Math.max(0, Number(d.currentValue ?? 0)),
        deltaLabel: typeof d.deltaLabel === 'string' ? d.deltaLabel : '',
        emailSentAt: typeof d.emailSentAt === 'string' ? d.emailSentAt : '',
        detectedBy: typeof d.detectedBy === 'string' ? d.detectedBy : '',
        createdAtIso: normalizeIso(d.createdAt),
        updatedAtIso: normalizeIso(d.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, ALERTS_COLLECTION);
  }
}

export async function createSeoDropAlert(
  candidate: DetectedAlertCandidate
): Promise<SeoDropAlert> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authorized sign-in required.');

  const id = makeAlertId();
  const payload: Record<string, unknown> = {
    id,
    dedupeKey: candidate.dedupeKey.slice(0, 160),
    severity: candidate.severity,
    metricType: candidate.metricType,
    status: 'active',
    title: candidate.title.slice(0, 200),
    message: candidate.message.slice(0, 600),
    previousValue: Math.max(0, Number(candidate.previousValue) || 0),
    currentValue: Math.max(0, Number(candidate.currentValue) || 0),
    deltaLabel: candidate.deltaLabel.slice(0, 60),
    detectedBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (candidate.articleId) payload.articleId = candidate.articleId.slice(0, 128);
  if (candidate.articleTitle) payload.articleTitle = candidate.articleTitle.slice(0, 240);
  if (candidate.periodLabel) payload.periodLabel = candidate.periodLabel.slice(0, 80);

  try {
    await setDoc(doc(db, ALERTS_COLLECTION, id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${ALERTS_COLLECTION}/${id}`);
  }

  const nowIso = new Date().toISOString();
  return {
    id,
    dedupeKey: String(payload.dedupeKey),
    severity: candidate.severity,
    metricType: candidate.metricType,
    status: 'active',
    title: String(payload.title),
    message: String(payload.message),
    articleId: candidate.articleId || '',
    articleTitle: candidate.articleTitle || '',
    periodLabel: candidate.periodLabel || '',
    previousValue: Number(payload.previousValue),
    currentValue: Number(payload.currentValue),
    deltaLabel: String(payload.deltaLabel),
    emailSentAt: '',
    detectedBy: uid,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
}

export async function updateSeoDropAlertStatus(
  alertId: string,
  status: SeoAlertStatus,
  emailSentAt?: string
): Promise<void> {
  if (!alertId || !/^[a-zA-Z0-9_-]{1,128}$/.test(alertId)) return;
  try {
    await updateDoc(doc(db, ALERTS_COLLECTION, alertId), {
      status,
      ...(emailSentAt ? { emailSentAt: emailSentAt.slice(0, 64) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${ALERTS_COLLECTION}/${alertId}`);
  }
}

export async function markSeoDropAlertEmailed(alertId: string, sentAtIso: string): Promise<void> {
  if (!alertId || !/^[a-zA-Z0-9_-]{1,128}$/.test(alertId)) return;
  try {
    await updateDoc(doc(db, ALERTS_COLLECTION, alertId), {
      emailSentAt: sentAtIso.slice(0, 64),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${ALERTS_COLLECTION}/${alertId}`);
  }
}

export async function deleteSeoDropAlert(alertId: string): Promise<void> {
  if (!alertId || !/^[a-zA-Z0-9_-]{1,128}$/.test(alertId)) return;
  try {
    await deleteDoc(doc(db, ALERTS_COLLECTION, alertId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${ALERTS_COLLECTION}/${alertId}`);
  }
}

interface ReviewBaselineMap {
  [articleId: string]: {
    seoScore: number;
    capturedAt: string;
  };
}

function loadBaselines(): ReviewBaselineMap {
  try {
    const raw = localStorage.getItem(BASELINE_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ReviewBaselineMap) : {};
  } catch {
    return {};
  }
}

function saveBaselines(map: ReviewBaselineMap): void {
  try {
    localStorage.setItem(BASELINE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

/**
 * Detects real ranking, traffic, keyword-tier, and review SEO score drops
 * from persisted monthly trends and published review baselines.
 */
export function detectSeoDropCandidates(
  trends: SeoMonthlyTrend[],
  articles: Article[],
  config: SeoAlertConfig
): DetectedAlertCandidate[] {
  const candidates: DetectedAlertCandidate[] = [];

  // 1. Compare latest two real monthly Search Console trend records
  if (trends.length >= 2) {
    const prev = trends[trends.length - 2];
    const curr = trends[trends.length - 1];
    const periodLabel = `${formatMonthLabel(prev.month)} → ${formatMonthLabel(curr.month)}`;

    if (prev.organicClicks > 0 && curr.organicClicks < prev.organicClicks) {
      const dropPct = ((prev.organicClicks - curr.organicClicks) / prev.organicClicks) * 100;
      if (dropPct >= config.trafficDropPct) {
        candidates.push({
          dedupeKey: `trend:clicks:${prev.month}:${curr.month}`,
          severity: dropPct >= Math.max(35, config.trafficDropPct + 15) ? 'critical' : 'warning',
          metricType: 'traffic',
          title: 'Monthly Organic Clicks Dropped',
          message: `Organic clicks fell from ${prev.organicClicks.toLocaleString()} to ${curr.organicClicks.toLocaleString()} (${periodLabel}). Inspect your top review articles for lost rankings or outdated titles.`,
          periodLabel,
          previousValue: prev.organicClicks,
          currentValue: curr.organicClicks,
          deltaLabel: `-${dropPct.toFixed(1)}%`,
        });
      }
    }

    if (prev.impressions > 0 && curr.impressions < prev.impressions) {
      const dropPct = ((prev.impressions - curr.impressions) / prev.impressions) * 100;
      if (dropPct >= config.trafficDropPct) {
        candidates.push({
          dedupeKey: `trend:impressions:${prev.month}:${curr.month}`,
          severity: dropPct >= Math.max(35, config.trafficDropPct + 15) ? 'critical' : 'warning',
          metricType: 'impressions',
          title: 'Search Impressions Dropped',
          message: `Search impressions fell from ${prev.impressions.toLocaleString()} to ${curr.impressions.toLocaleString()} (${periodLabel}). Check indexing status and sitemap health.`,
          periodLabel,
          previousValue: prev.impressions,
          currentValue: curr.impressions,
          deltaLabel: `-${dropPct.toFixed(1)}%`,
        });
      }
    }

    if (prev.avgPosition > 0 && curr.avgPosition > prev.avgPosition) {
      const posLoss = Math.round((curr.avgPosition - prev.avgPosition) * 10) / 10;
      if (posLoss >= config.rankDropPositions) {
        candidates.push({
          dedupeKey: `trend:position:${prev.month}:${curr.month}`,
          severity: posLoss >= config.rankDropPositions * 2 ? 'critical' : 'warning',
          metricType: 'position',
          title: 'Average Keyword Ranking Declined',
          message: `Average search position slipped from #${prev.avgPosition.toFixed(1)} to #${curr.avgPosition.toFixed(1)} (${periodLabel}). Review keyword cannibalization and refresh aging reviews.`,
          periodLabel,
          previousValue: prev.avgPosition,
          currentValue: curr.avgPosition,
          deltaLabel: `-${posLoss.toFixed(1)} pos`,
        });
      }
    }

    if (prev.top10Keywords > 0 && curr.top10Keywords < prev.top10Keywords) {
      const lost = prev.top10Keywords - curr.top10Keywords;
      if (lost >= config.top10DropCount) {
        candidates.push({
          dedupeKey: `trend:top10:${prev.month}:${curr.month}`,
          severity: lost >= Math.max(3, config.top10DropCount * 2) ? 'critical' : 'warning',
          metricType: 'keyword-tier',
          title: 'Top 10 Ranked Keywords Lost',
          message: `Top 10 keyword count dropped from ${prev.top10Keywords} to ${curr.top10Keywords} (${periodLabel}). Prioritize updating internal links and meta snippets on key review pages.`,
          periodLabel,
          previousValue: prev.top10Keywords,
          currentValue: curr.top10Keywords,
          deltaLabel: `-${lost} kw`,
        });
      }
    }

    if (prev.top3Keywords > 0 && curr.top3Keywords < prev.top3Keywords) {
      const lost = prev.top3Keywords - curr.top3Keywords;
      candidates.push({
        dedupeKey: `trend:top3:${prev.month}:${curr.month}`,
        severity: 'warning',
        metricType: 'keyword-tier',
        title: 'Top 3 Keywords Slipped',
        message: `Top 3 rankings moved from ${prev.top3Keywords} to ${curr.top3Keywords} (${periodLabel}). Check SERP competitors and FAQ coverage.`,
        periodLabel,
        previousValue: prev.top3Keywords,
        currentValue: curr.top3Keywords,
        deltaLabel: `-${lost} kw`,
      });
    }
  }

  // 2. Compare published review articles against last saved SEO score baseline
  const publishedReviews = articles.filter((a) => a.status === 'published' && isProductReviewArticle(a));
  const baselines = loadBaselines();
  const nextBaselines: ReviewBaselineMap = { ...baselines };
  const todayIso = new Date().toISOString();

  for (const review of publishedReviews) {
    const score = scoreArticleQuickSeo(review).score;
    const prev = baselines[review.id];
    if (prev && prev.seoScore - score >= 10) {
      const drop = prev.seoScore - score;
      candidates.push({
        dedupeKey: `review:score:${review.id}:${prev.seoScore}:${score}`,
        severity: drop >= 20 ? 'critical' : 'warning',
        metricType: 'seo-score',
        title: 'Review On-Page SEO Score Dropped',
        message: `This published review dropped from ${prev.seoScore}/100 to ${score}/100 compared with your last baseline check. Verify title, meta description, focus keyword, and alt text.`,
        articleId: review.id,
        articleTitle: review.title,
        periodLabel: `Baseline ${prev.capturedAt.slice(0, 10)}`,
        previousValue: prev.seoScore,
        currentValue: score,
        deltaLabel: `-${drop} pts`,
      });
    }
    nextBaselines[review.id] = { seoScore: score, capturedAt: todayIso };
  }

  saveBaselines(nextBaselines);
  return candidates;
}

export async function fetchAlertEmailStatus(): Promise<boolean> {
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  if (!token) return false;
  try {
    const resp = await fetch('/api/seo/alerts/email-status', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) return false;
    const data = (await resp.json()) as { emailProviderConfigured?: boolean };
    return Boolean(data.emailProviderConfigured);
  } catch {
    return false;
  }
}

export async function sendDropAlertsEmail(
  recipient: string,
  alerts: SeoDropAlert[]
): Promise<{ sentAt: string; alertCount: number }> {
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  if (!token) throw new Error('Sign in with an editor or admin account to send email alerts.');

  const resp = await fetch('/api/seo/alerts/send-email', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      recipient,
      alerts: alerts.slice(0, 20).map((a) => ({
        severity: a.severity,
        title: a.title,
        message: a.message,
        deltaLabel: a.deltaLabel,
        articleTitle: a.articleTitle,
      })),
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    error?: string;
    sentAt?: string;
    alertCount?: number;
  };
  if (!resp.ok) {
    throw new Error(data.error || `Unable to send email alerts (HTTP ${resp.status}).`);
  }
  return {
    sentAt: data.sentAt || new Date().toISOString(),
    alertCount: data.alertCount || alerts.length,
  };
}

export function parseEditorRecipientEmails(config: SeoAlertConfig): string[] {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const combined = [
    ...(config.editorEmails || '').split(/[,;\n]+/),
    config.recipientEmail || '',
  ];
  return Array.from(
    new Set(
      combined
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.length > 0 && e.length <= 200 && emailRegex.test(e))
    )
  ).slice(0, 10);
}

export function buildOverallHealthAlertCandidate(
  snapshot: SeoHealthSnapshot,
  threshold: number
): DetectedAlertCandidate | null {
  if (!snapshot.isReady) return null;
  const safeThreshold = Math.max(1, Math.min(100, Math.round(threshold || 85)));
  if (snapshot.overallScore >= safeThreshold) return null;

  const today = new Date().toISOString().slice(0, 10);
  const gap = safeThreshold - snapshot.overallScore;
  const lowestText = snapshot.lowestPillar
    ? ` Lowest pillar: ${snapshot.lowestPillar.label} (${snapshot.lowestPillar.score}/100 — ${snapshot.lowestPillar.detail}).`
    : '';

  return {
    dedupeKey: `site:overall-health:${today}:below-${safeThreshold}`,
    severity: snapshot.overallScore < 70 ? 'critical' : 'warning',
    metricType: 'seo-score',
    title: `Overall SEO Health Score Below ${safeThreshold}`,
    message: `Your overall SEO health score is ${snapshot.overallScore}/100 (${gap} pt${gap === 1 ? '' : 's'} below your ${safeThreshold}/100 target).${lowestText}`,
    periodLabel: `Daily Check ${today}`,
    previousValue: safeThreshold,
    currentValue: snapshot.overallScore,
    deltaLabel: `-${gap} pts`,
  };
}

export async function sendOverallHealthAlertEmail(
  recipients: string[],
  snapshot: SeoHealthSnapshot,
  threshold: number,
  isTest = false
): Promise<{ sentAt: string; recipients: string[] }> {
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  if (!token) {
    throw new Error('Sign in with an editor or admin account to send health score alert emails.');
  }

  const resp = await fetch('/api/seo/alerts/send-health-email', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      recipients,
      score: snapshot.overallScore,
      threshold,
      isTest,
      pillars: snapshot.pillars,
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    error?: string;
    sentAt?: string;
    recipients?: string[];
  };
  if (!resp.ok) {
    throw new Error(data.error || `Unable to send health alert email (HTTP ${resp.status}).`);
  }
  return {
    sentAt: data.sentAt || new Date().toISOString(),
    recipients: Array.isArray(data.recipients) ? data.recipients : recipients,
  };
}
