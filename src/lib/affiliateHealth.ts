import { auth } from './firebase';

export type LinkHealthStatus = 'healthy' | 'warning' | 'broken';

export interface LinkHealthResult {
  id: string;
  url: string;
  status: LinkHealthStatus;
  statusCode: number | null;
  finalUrl: string;
  redirectCount: number;
  latencyMs: number;
  reason: string;
  warnings: string[];
  checkedAt: string;
}

export interface LinkHealthStore {
  resultsById: Record<string, LinkHealthResult>;
  lastScanAt: string | null;
  autoCheckEnabled: boolean;
}

const HEALTH_STORAGE_KEY = 'slp_affiliate_health_v2';
const LEGACY_HEALTH_STORAGE_KEY = 'slp_affiliate_health_v1';
const AUTO_CHECK_STALE_MS = 6 * 60 * 60 * 1000; // 6 hours
const BATCH_SIZE = 20;

export const DEFAULT_HEALTH_STORE: LinkHealthStore = {
  resultsById: {},
  lastScanAt: null,
  autoCheckEnabled: true,
};

export function loadLinkHealthStore(): LinkHealthStore {
  if (typeof window === 'undefined') return DEFAULT_HEALTH_STORE;
  try {
    window.localStorage.removeItem(LEGACY_HEALTH_STORAGE_KEY);
    const raw = window.localStorage.getItem(HEALTH_STORAGE_KEY);
    if (!raw) return DEFAULT_HEALTH_STORE;
    const parsed = JSON.parse(raw) as Partial<LinkHealthStore>;
    return {
      resultsById:
        parsed.resultsById && typeof parsed.resultsById === 'object' ? parsed.resultsById : {},
      lastScanAt: typeof parsed.lastScanAt === 'string' ? parsed.lastScanAt : null,
      autoCheckEnabled:
        typeof parsed.autoCheckEnabled === 'boolean' ? parsed.autoCheckEnabled : true,
    };
  } catch {
    return DEFAULT_HEALTH_STORE;
  }
}

export function saveLinkHealthStore(store: LinkHealthStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HEALTH_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

export function isHealthScanStale(lastScanAt: string | null): boolean {
  if (!lastScanAt) return true;
  const ts = new Date(lastScanAt).getTime();
  if (Number.isNaN(ts)) return true;
  return Date.now() - ts >= AUTO_CHECK_STALE_MS;
}

export async function checkAffiliateUrlsBatch(
  items: Array<{ id: string; url: string }>,
  onBatchComplete?: (batchResults: LinkHealthResult[], doneCount: number, totalCount: number) => void
): Promise<LinkHealthResult[]> {
  if (items.length === 0) return [];
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in again to run link health checks.');
  }

  const idToken = await currentUser.getIdToken();
  const allResults: LinkHealthResult[] = [];
  let doneCount = 0;

  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    const chunk = items.slice(i, i + BATCH_SIZE);
    const resp = await fetch('/api/affiliate/check-health', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ items: chunk }),
    });

    if (!resp.ok) {
      let message = `Health check failed (HTTP ${resp.status}).`;
      try {
        const errJson = (await resp.json()) as { error?: string };
        if (errJson?.error) message = errJson.error;
      } catch {
        // Use fallback error message
      }
      throw new Error(message);
    }

    const data = (await resp.json()) as { results?: LinkHealthResult[] };
    const batch = Array.isArray(data.results) ? data.results : [];
    allResults.push(...batch);
    doneCount += chunk.length;
    onBatchComplete?.(batch, doneCount, items.length);
  }

  return allResults;
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportLinkHealthCsv(
  rows: Array<{
    label: string;
    network: string;
    url: string;
    health?: LinkHealthResult;
  }>
): void {
  const header = [
    'Label',
    'Network',
    'Status',
    'HTTP Code',
    'Latency (ms)',
    'Redirects',
    'Destination URL',
    'Final URL',
    'Reason / Notes',
    'Checked At',
  ].join(',');

  const body = rows.map((row) =>
    [
      row.label,
      row.network,
      row.health?.status || 'unchecked',
      row.health?.statusCode ?? '',
      row.health?.latencyMs ?? '',
      row.health?.redirectCount ?? '',
      row.url,
      row.health?.finalUrl || '',
      row.health?.warnings?.length ? row.health.warnings.join('; ') : row.health?.reason || '',
      row.health?.checkedAt || '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const blob = new Blob([[header, ...body].join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `softlifepicks-link-health-${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export type HeadScanStatusClass = '2xx' | '3xx' | '4xx' | '5xx' | 'error';

export interface HeadScanResult {
  id: string;
  url: string;
  method: 'HEAD';
  statusCode: number | null;
  statusClass: HeadScanStatusClass;
  latencyMs: number;
  location: string;
  serverHeader: string;
  note: string;
  error: string;
  checkedAt: string;
}

const HEAD_SCAN_BATCH_SIZE = 25;

export async function runQuickHeadScanBatch(
  items: Array<{ id: string; url: string }>,
  onBatchComplete?: (batchResults: HeadScanResult[], doneCount: number, totalCount: number) => void
): Promise<{ results: HeadScanResult[]; elapsedMs: number }> {
  if (items.length === 0) return { results: [], elapsedMs: 0 };
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in again to run a quick HEAD scan.');
  }

  const startedAt = Date.now();
  const idToken = await currentUser.getIdToken();
  const allResults: HeadScanResult[] = [];
  let doneCount = 0;

  for (let i = 0; i < items.length; i += HEAD_SCAN_BATCH_SIZE) {
    const chunk = items.slice(i, i + HEAD_SCAN_BATCH_SIZE);
    const resp = await fetch('/api/affiliate/quick-head-scan', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ items: chunk }),
    });

    if (!resp.ok) {
      let message = `Quick HEAD scan failed (HTTP ${resp.status}).`;
      try {
        const errJson = (await resp.json()) as { error?: string };
        if (errJson?.error) message = errJson.error;
      } catch {
        // Use fallback error message
      }
      throw new Error(message);
    }

    const data = (await resp.json()) as { results?: HeadScanResult[] };
    const batch = Array.isArray(data.results) ? data.results : [];
    allResults.push(...batch);
    doneCount += chunk.length;
    onBatchComplete?.(batch, doneCount, items.length);
  }

  return { results: allResults, elapsedMs: Date.now() - startedAt };
}

export function exportHeadScanCsv(
  rows: Array<{
    label: string;
    network: string;
    url: string;
    head?: HeadScanResult;
  }>
): void {
  const header = [
    'Label',
    'Network',
    'Method',
    'Status Code',
    'Class',
    'Latency (ms)',
    'Location Header',
    'Server',
    'Notes / Error',
    'URL',
    'Checked At',
  ].join(',');

  const body = rows.map((row) =>
    [
      row.label,
      row.network,
      row.head?.method || 'HEAD',
      row.head?.statusCode ?? '',
      row.head?.statusClass || 'unscanned',
      row.head?.latencyMs ?? '',
      row.head?.location || '',
      row.head?.serverHeader || '',
      row.head?.error || row.head?.note || '',
      row.url,
      row.head?.checkedAt || '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const blob = new Blob([[header, ...body].join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `softlifepicks-head-scan-${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface AffiliateCronSummary {
  total: number;
  ok2xx: number;
  redirect3xx: number;
  client4xx: number;
  server5xx: number;
  errors: number;
}

export interface AffiliateCronState {
  enabled: boolean;
  intervalDays: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastRunDurationMs: number | null;
  lastRunSummary: AffiliateCronSummary | null;
  lastError: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
  results: HeadScanResult[];
}

export interface AffiliateCronStatusResponse {
  state: AffiliateCronState;
  running: boolean;
}

async function authorizedCronFetch(
  endpoint: string,
  init?: RequestInit
): Promise<AffiliateCronStatusResponse> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in again to manage scheduled URL checks.');
  }
  const idToken = await currentUser.getIdToken();
  const resp = await fetch(endpoint, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      ...(init?.headers || {}),
    },
  });

  if (!resp.ok) {
    let message = `Scheduled scan request failed (HTTP ${resp.status}).`;
    try {
      const errJson = (await resp.json()) as { error?: string };
      if (errJson?.error) message = errJson.error;
    } catch {
      // Use fallback error message
    }
    throw new Error(message);
  }

  return (await resp.json()) as AffiliateCronStatusResponse;
}

export function fetchAffiliateCronStatus(): Promise<AffiliateCronStatusResponse> {
  return authorizedCronFetch('/api/affiliate/cron/status', { method: 'GET' });
}

export function updateAffiliateCronConfig(enabled: boolean): Promise<AffiliateCronStatusResponse> {
  return authorizedCronFetch('/api/affiliate/cron/config', {
    method: 'POST',
    body: JSON.stringify({ enabled }),
  });
}

export function triggerAffiliateCronRunNow(): Promise<AffiliateCronStatusResponse> {
  return authorizedCronFetch('/api/affiliate/cron/run', { method: 'POST' });
}


