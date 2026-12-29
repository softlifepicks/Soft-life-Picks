import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  GitBranch,
  Play,
  RefreshCw,
  Square,
  Tag,
  Timer,
  XCircle,
} from 'lucide-react';
import {
  loadHeadWorkerSettings,
  mapHeadWorkerResultToLinkHealth,
  runLiveHeadWorkerStream,
  saveHeadWorkerSettings,
  type HeadWorkerHop,
  type HeadWorkerIntervalOption,
  type HeadWorkerResult,
  type HeadWorkerSettings,
} from '../../lib/affiliateHeadWorker';
import type { LinkHealthResult } from '../../lib/affiliateHealth';

export interface HeadWorkerTarget {
  id: string;
  label: string;
  network: string;
  url: string;
}

interface AffiliateHeadWorkerPanelProps {
  targets: HeadWorkerTarget[];
  onResultsSynced?: (results: LinkHealthResult[]) => void;
}

type TraceFilter = 'all' | 'redirects' | 'ok' | 'http-issues' | 'errors';

function statusBadgeClasses(cls: HeadWorkerHop['statusClass']): string {
  if (cls === '2xx') return 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]';
  if (cls === '3xx') return 'bg-[#F4F6FA] border-[#CFD9E8] text-[#2E4F7C]';
  if (cls === '4xx' || cls === '5xx') return 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]';
  return 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]';
}

function shortHostAndPath(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./i, '');
    const path = u.pathname === '/' ? '' : u.pathname;
    const full = `${host}${path}`;
    return full.length > 52 ? `${full.slice(0, 50)}…` : full;
  } catch {
    return rawUrl.length > 52 ? `${rawUrl.slice(0, 50)}…` : rawUrl;
  }
}

function formatSecondsCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function AffiliateHeadWorkerPanel({
  targets,
  onResultsSynced,
}: AffiliateHeadWorkerPanelProps) {
  const [settings, setSettings] = useState<HeadWorkerSettings>(() => loadHeadWorkerSettings());
  const [running, setRunning] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [workerConcurrency, setWorkerConcurrency] = useState<number>(0);
  const [activeUrls, setActiveUrls] = useState<Record<string, { url: string; hops: HeadWorkerHop[] }>>({});
  const [resultsById, setResultsById] = useState<Record<string, HeadWorkerResult>>({});
  const [resultOrder, setResultOrder] = useState<string[]>([]);
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);
  const [filter, setFilter] = useState<TraceFilter>('all');
  const [error, setError] = useState<string | null>(null);
  const [lastCompletedAt, setLastCompletedAt] = useState<string | null>(null);
  const [lastElapsedMs, setLastElapsedMs] = useState<number | null>(null);
  const [countdownSec, setCountdownSec] = useState<number | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const runningRef = useRef(false);
  const targetsRef = useRef(targets);
  targetsRef.current = targets;

  const targetMetaById = useMemo(() => {
    const map = new Map<string, HeadWorkerTarget>();
    targets.forEach((t) => {
      if (!map.has(t.id)) map.set(t.id, t);
    });
    return map;
  }, [targets]);

  const uniqueTargets = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ id: string; url: string }> = [];
    for (const t of targets) {
      if (!/^https?:\/\//i.test(t.url)) continue;
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      list.push({ id: t.id, url: t.url });
    }
    return list;
  }, [targets]);

  const stopWorker = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    runningRef.current = false;
    setRunning(false);
    setActiveUrls({});
  }, []);

  const runWorker = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (runningRef.current) return;
      const items = uniqueTargets;
      if (items.length === 0) return;

      const controller = new AbortController();
      abortRef.current = controller;
      runningRef.current = true;
      setRunning(true);
      setError(null);
      setProgress({ done: 0, total: items.length });
      setActiveUrls({});
      if (!opts?.silent) {
        setExpanded(true);
      }

      try {
        const { results, elapsedMs } = await runLiveHeadWorkerStream(items, {
          maxRedirects: settings.maxRedirects,
          signal: controller.signal,
          callbacks: {
            onStart: (info) => {
              setWorkerConcurrency(info.workerConcurrency);
              setProgress({ done: 0, total: info.total });
            },
            onChecking: ({ id, url }) => {
              setActiveUrls((prev) => ({
                ...prev,
                [id]: { url, hops: [] },
              }));
            },
            onHop: ({ id, hop }) => {
              setActiveUrls((prev) => {
                const current = prev[id];
                if (!current) return prev;
                return {
                  ...prev,
                  [id]: { ...current, hops: [...current.hops, hop] },
                };
              });
            },
            onResult: ({ result, done, total }) => {
              setProgress({ done, total });
              setActiveUrls((prev) => {
                const next = { ...prev };
                delete next[result.id];
                return next;
              });
              setResultsById((prev) => ({ ...prev, [result.id]: result }));
              setResultOrder((prev) => [result.id, ...prev.filter((x) => x !== result.id)]);
            },
          },
        });

        if (!controller.signal.aborted) {
          setLastCompletedAt(new Date().toISOString());
          setLastElapsedMs(elapsedMs);
          if (results.length > 0 && onResultsSynced) {
            onResultsSynced(results.map(mapHeadWorkerResultToLinkHealth));
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : 'Live HTTP HEAD verification worker encountered an error.'
          );
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        runningRef.current = false;
        setRunning(false);
        setActiveUrls({});
        setProgress(null);
        if (settings.autoEnabled && settings.intervalSeconds > 0) {
          setCountdownSec(settings.intervalSeconds);
        }
      }
    },
    [onResultsSynced, settings.autoEnabled, settings.intervalSeconds, settings.maxRedirects, uniqueTargets]
  );

  // Clean up any in-flight stream on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Automated recurring interval timer
  useEffect(() => {
    if (!settings.autoEnabled || settings.intervalSeconds <= 0 || uniqueTargets.length === 0) {
      setCountdownSec(null);
      return;
    }

    setCountdownSec((prev) => (prev === null || prev <= 0 ? settings.intervalSeconds : prev));

    const timer = window.setInterval(() => {
      if (runningRef.current) return;
      setCountdownSec((prev) => {
        if (prev === null) return settings.intervalSeconds;
        if (prev <= 1) {
          void runWorker({ silent: true });
          return settings.intervalSeconds;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [runWorker, settings.autoEnabled, settings.intervalSeconds, uniqueTargets.length]);

  const updateSettings = useCallback((patch: Partial<HeadWorkerSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveHeadWorkerSettings(next);
      return next;
    });
  }, []);

  const summary = useMemo(() => {
    let ok2xx = 0;
    let redirect3xx = 0;
    let client4xx = 0;
    let server5xx = 0;
    let errors = 0;
    let withRedirects = 0;
    let totalHops = 0;
    let latencySum = 0;
    let tagDropped = 0;

    const all = Object.values(resultsById);
    for (const r of all) {
      if (r.finalStatusClass === '2xx') ok2xx += 1;
      else if (r.finalStatusClass === '3xx') redirect3xx += 1;
      else if (r.finalStatusClass === '4xx') client4xx += 1;
      else if (r.finalStatusClass === '5xx') server5xx += 1;
      else errors += 1;

      if (r.redirectCount > 0) withRedirects += 1;
      if (r.hasAffiliateTagPreserved === false) tagDropped += 1;
      totalHops += r.hops.length;
      latencySum += r.totalLatencyMs;
    }

    return {
      total: all.length,
      ok2xx,
      redirect3xx,
      client4xx,
      server5xx,
      errors,
      withRedirects,
      totalHops,
      tagDropped,
      avgLatencyMs: all.length > 0 ? Math.round(latencySum / all.length) : 0,
    };
  }, [resultsById]);

  const filteredTraces = useMemo(() => {
    return resultOrder
      .map((id) => resultsById[id])
      .filter((r): r is HeadWorkerResult => Boolean(r))
      .filter((r) => {
        if (filter === 'redirects') return r.redirectCount > 0;
        if (filter === 'ok') return r.finalStatusClass === '2xx';
        if (filter === 'http-issues') {
          return r.finalStatusClass === '4xx' || r.finalStatusClass === '5xx';
        }
        if (filter === 'errors') return r.finalStatusClass === 'error' || r.hasLoop;
        return true;
      });
  }, [filter, resultOrder, resultsById]);

  const activeEntries = Object.entries(activeUrls);
  const pct =
    running && progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : 0;

  return (
    <div className="px-6 py-4 bg-white border-b border-[#EFE8E1] space-y-3">
      {/* Header & Worker Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
              running
                ? 'bg-[#F8F1F2] text-[#A56572]'
                : summary.errors > 0 || summary.client4xx + summary.server5xx > 0
                ? 'bg-[#FFFBF2] text-[#6B4F1D]'
                : summary.total > 0
                ? 'bg-[#F4F8F4] text-[#2D5F36]'
                : 'bg-[#FAF7F4] text-[#8C715B]'
            }`}
          >
            {running ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Activity className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#34312F]">
                Live HTTP HEAD Verification Worker
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium border tabular-nums ${
                  running
                    ? 'bg-[#F8F1F2] border-[#E6CFD4] text-[#7D4652]'
                    : settings.autoEnabled && countdownSec !== null
                    ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                    : 'bg-[#FAF7F4] border-[#DFD5CA] text-[#6B645E]'
                }`}
              >
                {running && progress
                  ? `Streaming ${progress.done}/${progress.total}${workerConcurrency ? ` · ${workerConcurrency} workers` : ''}`
                  : settings.autoEnabled && countdownSec !== null
                  ? `Auto · Next in ${formatSecondsCountdown(countdownSec)}`
                  : 'On-demand'}
              </span>
              {summary.tagDropped > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FDF2F2] border border-[#F1D5D5] text-[#9E3535] text-[10px] font-medium">
                  <Tag className="w-2.5 h-2.5" />
                  <span>{summary.tagDropped} tag dropped in redirect</span>
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#6B645E] mt-0.5">
              Traces real HTTP HEAD status codes hop-by-hop across partner redirects in real time
              {lastCompletedAt
                ? ` · Last run: ${new Date(lastCompletedAt).toLocaleTimeString([], {
                    hour: 'numeric',
                    minute: '2-digit',
                    second: '2-digit',
                  })}${lastElapsedMs !== null ? ` (${(lastElapsedMs / 1000).toFixed(1)}s)` : ''}`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center gap-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg px-2.5 py-1.5 text-[11px] text-[#5E5751]">
            <Timer className="w-3 h-3 text-[#8C715B]" />
            <label htmlFor="head-worker-interval" className="sr-only">
              Auto-verify interval
            </label>
            <select
              id="head-worker-interval"
              value={settings.autoEnabled ? settings.intervalSeconds : 0}
              onChange={(e) => {
                const val = Number(e.target.value) as HeadWorkerIntervalOption;
                if (val === 0) {
                  updateSettings({ autoEnabled: false });
                  setCountdownSec(null);
                } else {
                  updateSettings({ autoEnabled: true, intervalSeconds: val });
                  setCountdownSec(val);
                }
              }}
              className="bg-transparent text-[#34312F] font-medium focus:outline-none cursor-pointer"
            >
              <option value={0}>Auto: Off</option>
              <option value={300}>Auto: 5m</option>
              <option value={900}>Auto: 15m</option>
              <option value={1800}>Auto: 30m</option>
            </select>
          </div>

          <div className="inline-flex items-center gap-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg px-2.5 py-1.5 text-[11px] text-[#5E5751]">
            <GitBranch className="w-3 h-3 text-[#8C715B]" />
            <label htmlFor="head-worker-hops" className="sr-only">
              Max redirect hops
            </label>
            <select
              id="head-worker-hops"
              value={settings.maxRedirects}
              onChange={(e) => updateSettings({ maxRedirects: Number(e.target.value) })}
              className="bg-transparent text-[#34312F] font-medium focus:outline-none cursor-pointer"
            >
              <option value={3}>Max 3 hops</option>
              <option value={5}>Max 5 hops</option>
              <option value={6}>Max 6 hops</option>
            </select>
          </div>

          {running ? (
            <button
              type="button"
              onClick={stopWorker}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#9E3535] hover:bg-[#842929] text-white text-[11px] font-medium cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Stop Worker</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={uniqueTargets.length === 0}
              onClick={() => void runWorker()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#34312F] hover:bg-[#4B4643] text-white text-[11px] font-medium disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>Run Live HEAD ({uniqueTargets.length})</span>
            </button>
          )}

          {(summary.total > 0 || running) && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[11px] font-medium text-[#5E5751] cursor-pointer"
            >
              <span>{expanded ? 'Hide Feed' : `Trace Feed (${summary.total})`}</span>
              {expanded ? (
                <ChevronUp className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Animated Progress Bar */}
      {running && progress && (
        <div className="h-1 w-full bg-[#EFE8E1] rounded-full overflow-hidden">
          <div
            className="h-full bg-[#A56572] transition-all duration-200"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}

      {/* Live Error */}
      {error && (
        <div className="p-2.5 rounded-lg bg-[#FDF2F2] border border-[#F1D5D5] text-[11px] text-[#9E3535]">
          {error}
        </div>
      )}

      {/* Live Response Telemetry Strip */}
      {(summary.total > 0 || running) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] tabular-nums bg-[#FAF7F4]/70 border border-[#EFE8E1] rounded-lg px-3.5 py-2">
          <span className="inline-flex items-center gap-1 text-[#2D5F36] font-medium">
            <CheckCircle2 className="w-3 h-3" />
            <span>{summary.ok2xx} 2xx OK</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[#2E4F7C] font-medium">
            <GitBranch className="w-3 h-3" />
            <span>{summary.withRedirects} redirected</span>
          </span>
          {summary.redirect3xx > 0 && (
            <span className="text-[#2E4F7C]">{summary.redirect3xx} stopped 3xx</span>
          )}
          <span
            className={`inline-flex items-center gap-1 font-medium ${
              summary.client4xx + summary.server5xx > 0 ? 'text-[#6B4F1D]' : 'text-[#7B736C]'
            }`}
          >
            <AlertTriangle className="w-3 h-3" />
            <span>
              {summary.client4xx} 4xx · {summary.server5xx} 5xx
            </span>
          </span>
          <span
            className={`inline-flex items-center gap-1 font-medium ${
              summary.errors > 0 ? 'text-[#9E3535]' : 'text-[#7B736C]'
            }`}
          >
            <XCircle className="w-3 h-3" />
            <span>{summary.errors} errors</span>
          </span>
          <span className="text-[#7B736C] ml-auto">
            {summary.totalHops} hops · avg {summary.avgLatencyMs}ms
          </span>
        </div>
      )}

      {/* Expandable Live Stream Feed & Redirect Chain Inspector */}
      {expanded && (
        <div className="border border-[#EAE1D8] rounded-xl overflow-hidden bg-[#FAF7F4]/50">
          {/* Feed Filter Pills */}
          <div className="px-3.5 py-2 bg-white border-b border-[#EFE8E1] flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${summary.total})` },
                  { id: 'redirects', label: `Redirects (${summary.withRedirects})` },
                  { id: 'ok', label: `2xx (${summary.ok2xx})` },
                  {
                    id: 'http-issues',
                    label: `4xx/5xx (${summary.client4xx + summary.server5xx})`,
                  },
                  { id: 'errors', label: `Errors (${summary.errors})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  className={`px-2.5 py-1 rounded-full border font-medium transition-colors cursor-pointer ${
                    filter === opt.id
                      ? 'bg-[#34312F] text-white border-[#34312F]'
                      : 'bg-white text-[#5E5751] border-[#E5DBD1] hover:border-[#A56572]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {activeEntries.length > 0 && (
              <span className="text-[10px] text-[#A56572] font-medium tabular-nums">
                {activeEntries.length} in flight…
              </span>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-[#EFE8E1]">
            {/* Live In-Flight Probes */}
            {activeEntries.map(([id, active]) => {
              const meta = targetMetaById.get(id);
              return (
                <div key={`active-${id}`} className="px-3.5 py-2.5 bg-[#FDF9F8] flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 min-w-0">
                      <RefreshCw className="w-3 h-3 animate-spin text-[#A56572] shrink-0" />
                      <span className="font-medium text-[#34312F] truncate">
                        {meta?.label || shortHostAndPath(active.url)}
                      </span>
                      {meta?.network && (
                        <span className="text-[10px] text-[#8C715B] shrink-0">{meta.network}</span>
                      )}
                    </div>
                    <span className="text-[10px] text-[#7D4652] shrink-0 tabular-nums">
                      {active.hops.length > 0
                        ? `Hop ${active.hops.length + 1}…`
                        : 'Probing HEAD…'}
                    </span>
                  </div>
                  {active.hops.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pl-5 text-[10px] tabular-nums">
                      {active.hops.map((hop) => (
                        <span
                          key={`active-hop-${id}-${hop.hopIndex}`}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-medium ${statusBadgeClasses(
                            hop.statusClass
                          )}`}
                        >
                          <span>{hop.statusCode ?? 'ERR'}</span>
                          <span className="opacity-70">{hop.latencyMs}ms</span>
                        </span>
                      ))}
                      <ArrowRight className="w-3 h-3 text-[#A56572] animate-pulse" />
                    </div>
                  )}
                </div>
              );
            })}

            {/* Completed Redirect Chain Traces */}
            {filteredTraces.map((trace) => {
              const meta = targetMetaById.get(trace.id);
              const isOpen = expandedTraceId === trace.id;
              return (
                <div key={trace.id} className="bg-white">
                  <button
                    type="button"
                    onClick={() => setExpandedTraceId((prev) => (prev === trace.id ? null : trace.id))}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-[#FAF7F4]/70 transition-colors cursor-pointer"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold tabular-nums shrink-0 ${statusBadgeClasses(
                            trace.finalStatusClass
                          )}`}
                        >
                          <span>{trace.finalStatusCode ?? 'ERR'}</span>
                        </span>
                        <span className="text-xs font-medium text-[#34312F] truncate">
                          {meta?.label || shortHostAndPath(trace.url)}
                        </span>
                        {trace.redirectCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#F4F6FA] border border-[#CFD9E8] text-[#2E4F7C] text-[10px] font-medium tabular-nums shrink-0">
                            {trace.redirectCount} {trace.redirectCount === 1 ? 'hop' : 'hops'}
                          </span>
                        )}
                        {trace.hasLoop && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FDF2F2] border border-[#F1D5D5] text-[#9E3535] text-[10px] font-medium shrink-0">
                            Loop
                          </span>
                        )}
                        {trace.hasAffiliateTagPreserved === true && (
                          <span className="px-1.5 py-0.5 rounded bg-[#F4F8F4] border border-[#D4E4D4] text-[#2D5F36] text-[10px] font-medium shrink-0">
                            Tag kept
                          </span>
                        )}
                        {trace.hasAffiliateTagPreserved === false && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FDF2F2] border border-[#F1D5D5] text-[#9E3535] text-[10px] font-medium shrink-0">
                            Tag missing
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5 text-[10px] text-[#7B736C] shrink-0 tabular-nums">
                        <span className="hidden md:inline truncate max-w-[200px]" title={trace.note}>
                          {trace.note}
                        </span>
                        <span>{trace.totalLatencyMs}ms</span>
                        {isOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </div>
                    </div>

                    {/* Compact Hop Chain Preview */}
                    {trace.hops.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[10px] tabular-nums">
                        {trace.hops.map((hop, i) => (
                          <span key={`${trace.id}-hop-chip-${hop.hopIndex}`} className="inline-flex items-center gap-1">
                            {i > 0 && <ArrowRight className="w-2.5 h-2.5 text-[#B6ACA2]" />}
                            <span
                              className={`px-1.5 py-0.5 rounded border font-medium ${statusBadgeClasses(
                                hop.statusClass
                              )}`}
                            >
                              {hop.statusCode ?? 'ERR'}
                            </span>
                            <span className="text-[#6B645E] truncate max-w-[140px]">
                              {shortHostAndPath(hop.url)}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                  </button>

                  {/* Detailed Per-Hop Redirect Headers */}
                  {isOpen && (
                    <div className="px-4 py-3 bg-[#FAF7F4]/90 border-t border-[#EFE8E1] space-y-2 text-[11px]">
                      {trace.hops.map((hop) => {
                        const safeHopUrl = /^https?:\/\//i.test(hop.url);
                        const safeLocUrl = /^https?:\/\//i.test(hop.location);
                        return (
                          <div
                            key={`${trace.id}-detail-${hop.hopIndex}`}
                            className="bg-white border border-[#E5DBD1] rounded-lg px-3 py-2 space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-[10px] uppercase tracking-wider font-semibold text-[#8C715B]">
                                  Hop {hop.hopIndex + 1} · HEAD
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold tabular-nums ${statusBadgeClasses(
                                    hop.statusClass
                                  )}`}
                                >
                                  {hop.statusCode ?? 'ERR'}
                                </span>
                                {hop.serverHeader && (
                                  <span className="text-[10px] text-[#7B736C] truncate max-w-[140px]">
                                    {hop.serverHeader}
                                  </span>
                                )}
                                {hop.contentType && (
                                  <span className="text-[10px] text-[#8A8078] truncate max-w-[120px]">
                                    {hop.contentType}
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] text-[#7B736C] tabular-nums">
                                {hop.latencyMs}ms
                              </span>
                            </div>

                            {safeHopUrl ? (
                              <a
                                href={hop.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-[#34312F] hover:text-[#A56572] hover:underline break-all"
                              >
                                <span>{hop.url}</span>
                                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                              </a>
                            ) : (
                              <p className="text-[11px] text-[#6B645E] break-all">{hop.url}</p>
                            )}

                            {safeLocUrl && (
                              <p className="text-[10px] text-[#2E4F7C] break-all">
                                Location → {hop.location}
                              </p>
                            )}
                            {hop.error && (
                              <p className="text-[10px] text-[#9E3535]">{hop.error}</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            {activeEntries.length === 0 && filteredTraces.length === 0 && (
              <div className="py-6 text-center text-[11px] text-[#7B736C]">
                No redirect traces match this filter.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
