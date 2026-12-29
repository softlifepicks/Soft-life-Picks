import { auth } from './firebase';
import type { HeadScanStatusClass, LinkHealthResult } from './affiliateHealth';

export interface HeadWorkerHop {
  hopIndex: number;
  url: string;
  method: 'HEAD';
  statusCode: number | null;
  statusClass: HeadScanStatusClass;
  latencyMs: number;
  location: string;
  serverHeader: string;
  contentType: string;
  error: string;
}

export interface HeadWorkerResult {
  id: string;
  url: string;
  finalUrl: string;
  finalStatusCode: number | null;
  finalStatusClass: HeadScanStatusClass;
  redirectCount: number;
  totalLatencyMs: number;
  hops: HeadWorkerHop[];
  hasLoop: boolean;
  hasCrossDomainRedirect: boolean;
  hasAffiliateTagPreserved: boolean | null;
  note: string;
  error: string;
  checkedAt: string;
}

export interface HeadWorkerSummary {
  ok2xx: number;
  redirect3xx: number;
  client4xx: number;
  server5xx: number;
  errors: number;
  totalHops: number;
}

export type HeadWorkerIntervalOption = 0 | 300 | 900 | 1800; // off | 5m | 15m | 30m

export interface HeadWorkerSettings {
  autoEnabled: boolean;
  intervalSeconds: HeadWorkerIntervalOption;
  maxRedirects: number;
}

const HEAD_WORKER_SETTINGS_KEY = 'slp_affiliate_head_worker_v1';
const HEAD_WORKER_CHUNK_SIZE = 40;

export const DEFAULT_HEAD_WORKER_SETTINGS: HeadWorkerSettings = {
  autoEnabled: false,
  intervalSeconds: 900,
  maxRedirects: 5,
};

export function loadHeadWorkerSettings(): HeadWorkerSettings {
  if (typeof window === 'undefined') return DEFAULT_HEAD_WORKER_SETTINGS;
  try {
    const raw = window.localStorage.getItem(HEAD_WORKER_SETTINGS_KEY);
    if (!raw) return DEFAULT_HEAD_WORKER_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<HeadWorkerSettings>;
    const allowedIntervals: HeadWorkerIntervalOption[] = [0, 300, 900, 1800];
    const interval = allowedIntervals.includes(parsed.intervalSeconds as HeadWorkerIntervalOption)
      ? (parsed.intervalSeconds as HeadWorkerIntervalOption)
      : DEFAULT_HEAD_WORKER_SETTINGS.intervalSeconds;
    const maxRedirects =
      typeof parsed.maxRedirects === 'number' && parsed.maxRedirects >= 1 && parsed.maxRedirects <= 6
        ? Math.floor(parsed.maxRedirects)
        : DEFAULT_HEAD_WORKER_SETTINGS.maxRedirects;
    return {
      autoEnabled: typeof parsed.autoEnabled === 'boolean' ? parsed.autoEnabled : false,
      intervalSeconds: interval,
      maxRedirects,
    };
  } catch {
    return DEFAULT_HEAD_WORKER_SETTINGS;
  }
}

export function saveHeadWorkerSettings(settings: HeadWorkerSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HEAD_WORKER_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

type HeadWorkerStreamEvent =
  | { type: 'start'; total: number; workerConcurrency: number; startedAt: string }
  | { type: 'checking'; id: string; url: string; index: number; total: number }
  | { type: 'hop'; id: string; hop: HeadWorkerHop }
  | { type: 'result'; result: HeadWorkerResult; done: number; total: number }
  | { type: 'done'; total: number; done: number; elapsedMs: number; summary: HeadWorkerSummary };

export interface HeadWorkerStreamCallbacks {
  onStart?: (info: { total: number; workerConcurrency: number; startedAt: string }) => void;
  onChecking?: (info: { id: string; url: string; index: number; total: number }) => void;
  onHop?: (info: { id: string; hop: HeadWorkerHop }) => void;
  onResult?: (info: { result: HeadWorkerResult; done: number; total: number }) => void;
}

export async function runLiveHeadWorkerStream(
  items: Array<{ id: string; url: string }>,
  options: {
    maxRedirects?: number;
    signal?: AbortSignal;
    callbacks?: HeadWorkerStreamCallbacks;
  } = {}
): Promise<{ results: HeadWorkerResult[]; summary: HeadWorkerSummary; elapsedMs: number }> {
  const startedAt = Date.now();
  const emptySummary: HeadWorkerSummary = {
    ok2xx: 0,
    redirect3xx: 0,
    client4xx: 0,
    server5xx: 0,
    errors: 0,
    totalHops: 0,
  };

  if (items.length === 0) {
    return { results: [], summary: emptySummary, elapsedMs: 0 };
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in again to start the live HTTP HEAD worker.');
  }

  const idToken = await currentUser.getIdToken();
  const allResults: HeadWorkerResult[] = [];
  const cumulativeSummary: HeadWorkerSummary = { ...emptySummary };
  let completedOverall = 0;

  for (let offset = 0; offset < items.length; offset += HEAD_WORKER_CHUNK_SIZE) {
    if (options.signal?.aborted) break;
    const chunk = items.slice(offset, offset + HEAD_WORKER_CHUNK_SIZE);

    const resp = await fetch('/api/affiliate/head-worker/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        items: chunk,
        maxRedirects: options.maxRedirects ?? 5,
      }),
      signal: options.signal,
    });

    if (!resp.ok) {
      let msg = `Live HEAD worker failed (HTTP ${resp.status}).`;
      try {
        const errJson = (await resp.json()) as { error?: string };
        if (errJson?.error) msg = errJson.error;
      } catch {
        // Ignore parse failure
      }
      throw new Error(msg);
    }

    if (!resp.body) {
      throw new Error('Streaming response is not supported in this browser.');
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const handleLine = (rawLine: string) => {
      const trimmed = rawLine.trim();
      if (!trimmed) return;
      let event: HeadWorkerStreamEvent;
      try {
        event = JSON.parse(trimmed) as HeadWorkerStreamEvent;
      } catch {
        return;
      }

      if (event.type === 'start') {
        if (offset === 0) {
          options.callbacks?.onStart?.({
            total: items.length,
            workerConcurrency: event.workerConcurrency,
            startedAt: event.startedAt,
          });
        }
      } else if (event.type === 'checking') {
        options.callbacks?.onChecking?.({
          id: event.id,
          url: event.url,
          index: offset + event.index,
          total: items.length,
        });
      } else if (event.type === 'hop') {
        options.callbacks?.onHop?.({
          id: event.id,
          hop: event.hop,
        });
      } else if (event.type === 'result') {
        allResults.push(event.result);
        completedOverall += 1;
        cumulativeSummary.totalHops += event.result.hops.length;
        if (event.result.finalStatusClass === '2xx') cumulativeSummary.ok2xx += 1;
        else if (event.result.finalStatusClass === '3xx') cumulativeSummary.redirect3xx += 1;
        else if (event.result.finalStatusClass === '4xx') cumulativeSummary.client4xx += 1;
        else if (event.result.finalStatusClass === '5xx') cumulativeSummary.server5xx += 1;
        else cumulativeSummary.errors += 1;

        options.callbacks?.onResult?.({
          result: event.result,
          done: completedOverall,
          total: items.length,
        });
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newlineIdx = buffer.indexOf('\n');
        while (newlineIdx !== -1) {
          const line = buffer.slice(0, newlineIdx);
          buffer = buffer.slice(newlineIdx + 1);
          handleLine(line);
          newlineIdx = buffer.indexOf('\n');
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        handleLine(buffer);
      }
    } finally {
      reader.releaseLock();
    }
  }

  return {
    results: allResults,
    summary: cumulativeSummary,
    elapsedMs: Date.now() - startedAt,
  };
}

/**
 * Maps a live HEAD redirect-chain trace into a LinkHealthResult without falsely
 * flagging retail/shortener hosts that reject HEAD (403/405/429/501/503) as dead.
 */
export function mapHeadWorkerResultToLinkHealth(res: HeadWorkerResult): LinkHealthResult {
  const warnings: string[] = [];

  if (res.hasCrossDomainRedirect) {
    try {
      const host = new URL(res.finalUrl).hostname.replace(/^www\./i, '');
      warnings.push(`Cross-domain redirect → ${host}`);
    } catch {
      warnings.push('Cross-domain redirect detected');
    }
  }
  if (res.hasAffiliateTagPreserved === false) {
    warnings.push('Affiliate tracking tag missing at final destination');
  }
  if (res.totalLatencyMs > 4000) {
    warnings.push(`Slow redirect chain (${(res.totalLatencyMs / 1000).toFixed(1)}s)`);
  }

  let status: LinkHealthResult['status'] = 'broken';
  const code = res.finalStatusCode;

  if (res.hasLoop) {
    status = 'broken';
  } else if (res.finalStatusClass === '2xx') {
    status = warnings.length > 0 ? 'warning' : 'healthy';
  } else if (
    code !== null &&
    [403, 405, 429, 501, 503, 999].includes(code)
  ) {
    status = 'warning';
    warnings.unshift(res.note || `Partner host returned HTTP ${code} on HEAD`);
  } else if (res.finalStatusClass === '3xx') {
    status = 'warning';
    warnings.unshift(res.note || 'Stopped at redirect response');
  } else if (
    code !== null &&
    res.note.toLowerCase().includes('often rejects head')
  ) {
    status = 'warning';
    warnings.unshift(res.note);
  } else {
    status = 'broken';
  }

  return {
    id: res.id,
    url: res.url,
    status,
    statusCode: res.finalStatusCode,
    finalUrl: res.finalUrl,
    redirectCount: res.redirectCount,
    latencyMs: res.totalLatencyMs,
    reason: warnings[0] || res.note || res.error || 'HEAD probe complete',
    warnings,
    checkedAt: res.checkedAt,
  };
}
