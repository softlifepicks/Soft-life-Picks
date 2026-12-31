import { auth } from './firebase';
import {
  formatBytes,
  formatDurationMs,
  formatVitalValue,
  VITAL_META,
  VITAL_ORDER,
  type ImageTimingRecord,
  type PerfMonitorStore,
  type VitalMetricKey,
  type VitalRating,
} from './webVitalsMonitor';

export type CwvAlertSeverity = 'needs-improvement' | 'poor';

export interface CwvAlertHistoryEntry {
  id: string;
  sentAt: string;
  kind: 'auto' | 'manual' | 'test';
  status: 'sent' | 'failed';
  metrics: string[];
  detail: string;
}

export interface CwvEmailAlertConfig {
  enabled: boolean;
  recipients: string;
  alertOnSeverity: CwvAlertSeverity;
  cooldownMinutes: number;
  watchedMetrics: Record<VitalMetricKey, boolean>;
  lastSentAt: string | null;
  lastSentSignature: string | null;
  history: CwvAlertHistoryEntry[];
}

export interface VitalBreachPayload {
  key: VitalMetricKey;
  label: string;
  fullName: string;
  rating: Exclude<VitalRating, 'good' | 'pending'>;
  valueFormatted: string;
  thresholdFormatted: string;
  route: string;
}

export interface SlowImageAlertPayload {
  label: string;
  route: string;
  durationFormatted: string;
  sizeFormatted: string;
}

const STORAGE_KEY = 'slp_cwv_email_alerts_v1';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function defaultCwvAlertConfig(fallbackEmail = ''): CwvEmailAlertConfig {
  return {
    enabled: false,
    recipients: fallbackEmail,
    alertOnSeverity: 'needs-improvement',
    cooldownMinutes: 60,
    watchedMetrics: {
      lcp: true,
      inp: true,
      cls: true,
      fcp: true,
      ttfb: true,
    },
    lastSentAt: null,
    lastSentSignature: null,
    history: [],
  };
}

export function loadCwvAlertConfig(fallbackEmail = ''): CwvEmailAlertConfig {
  const base = defaultCwvAlertConfig(fallbackEmail);
  if (typeof window === 'undefined') return base;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<CwvEmailAlertConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      recipients:
        typeof parsed.recipients === 'string' && parsed.recipients.trim().length > 0
          ? parsed.recipients
          : fallbackEmail,
      alertOnSeverity:
        parsed.alertOnSeverity === 'poor' ? 'poor' : 'needs-improvement',
      cooldownMinutes:
        typeof parsed.cooldownMinutes === 'number' && parsed.cooldownMinutes >= 5
          ? Math.min(1440, Math.round(parsed.cooldownMinutes))
          : 60,
      watchedMetrics: {
        lcp: parsed.watchedMetrics?.lcp ?? true,
        inp: parsed.watchedMetrics?.inp ?? true,
        cls: parsed.watchedMetrics?.cls ?? true,
        fcp: parsed.watchedMetrics?.fcp ?? true,
        ttfb: parsed.watchedMetrics?.ttfb ?? true,
      },
      lastSentAt: typeof parsed.lastSentAt === 'string' ? parsed.lastSentAt : null,
      lastSentSignature:
        typeof parsed.lastSentSignature === 'string' ? parsed.lastSentSignature : null,
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, 10) : [],
    };
  } catch {
    return base;
  }
}

export function saveCwvAlertConfig(config: CwvEmailAlertConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...config,
        history: config.history.slice(0, 10),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function parseRecipientsList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,;\n]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => EMAIL_REGEX.test(s))
    )
  ).slice(0, 10);
}

export function evaluateVitalBreaches(
  store: PerfMonitorStore,
  config: CwvEmailAlertConfig
): { breaches: VitalBreachPayload[]; signature: string } {
  const breaches: VitalBreachPayload[] = [];

  for (const key of VITAL_ORDER) {
    if (!config.watchedMetrics[key]) continue;
    const measurement = store.vitals[key];
    if (!measurement) continue;
    if (measurement.rating === 'good' || measurement.rating === 'pending') continue;
    if (config.alertOnSeverity === 'poor' && measurement.rating !== 'poor') continue;

    const meta = VITAL_META[key];
    breaches.push({
      key,
      label: meta.label,
      fullName: meta.fullName,
      rating: measurement.rating,
      valueFormatted: formatVitalValue(key, measurement.value),
      thresholdFormatted:
        key === 'cls'
          ? String(meta.goodThreshold)
          : formatDurationMs(meta.goodThreshold),
      route: measurement.route || '/',
    });
  }

  const signature = breaches
    .map((b) => `${b.key}:${b.rating}`)
    .sort()
    .join('|');

  return { breaches, signature };
}

export function buildSlowImageAlertPayload(images: ImageTimingRecord[]): SlowImageAlertPayload[] {
  return [...images]
    .filter((img) => img.isSlow)
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, 5)
    .map((img) => ({
      label: img.label,
      route: img.route,
      durationFormatted: formatDurationMs(img.durationMs),
      sizeFormatted: img.cached ? 'Cached' : formatBytes(img.transferBytes || img.decodedBytes),
    }));
}

export function shouldAutoSendCwvAlert(
  breaches: VitalBreachPayload[],
  signature: string,
  config: CwvEmailAlertConfig
): boolean {
  if (!config.enabled || breaches.length === 0) return false;
  if (parseRecipientsList(config.recipients).length === 0) return false;
  if (!config.lastSentAt) return true;

  const elapsedMs = Date.now() - new Date(config.lastSentAt).getTime();
  const cooldownMs = Math.max(5, config.cooldownMinutes) * 60 * 1000;
  if (!Number.isFinite(elapsedMs) || elapsedMs >= cooldownMs) return true;

  // Allow immediate re-alert if a worse/new breach signature occurs beyond a 2-minute debounce
  if (signature !== config.lastSentSignature && elapsedMs > 2 * 60 * 1000) {
    return true;
  }

  return false;
}

export async function checkCwvEmailProviderStatus(): Promise<boolean> {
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

export async function sendCwvAlertEmail(params: {
  recipients: string[];
  breaches: VitalBreachPayload[];
  slowImages: SlowImageAlertPayload[];
  isTest?: boolean;
}): Promise<{ ok: true; sentAt: string; recipients: string[] }> {
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  if (!token) {
    throw new Error('Sign in as an editor or admin to send performance alert emails.');
  }

  const resp = await fetch('/api/performance/alerts/send-vitals-email', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      recipients: params.recipients,
      breaches: params.breaches,
      slowImages: params.slowImages,
      isTest: Boolean(params.isTest),
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    error?: string;
    ok?: boolean;
    sentAt?: string;
    recipients?: string[];
  };

  if (!resp.ok) {
    throw new Error(data.error || `Unable to send alert email (HTTP ${resp.status}).`);
  }

  return {
    ok: true,
    sentAt: data.sentAt || new Date().toISOString(),
    recipients: Array.isArray(data.recipients) ? data.recipients : params.recipients,
  };
}
