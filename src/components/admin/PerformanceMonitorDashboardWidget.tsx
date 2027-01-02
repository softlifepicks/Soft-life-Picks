import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Gauge,
  Image as ImageIcon,
  Loader2,
  Mail,
  RefreshCw,
  Send,
  Trash2,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  buildSlowImageAlertPayload,
  checkCwvEmailProviderStatus,
  evaluateVitalBreaches,
  loadCwvAlertConfig,
  parseRecipientsList,
  saveCwvAlertConfig,
  sendCwvAlertEmail,
  shouldAutoSendCwvAlert,
  type CwvAlertHistoryEntry,
  type CwvAlertSeverity,
  type CwvEmailAlertConfig,
} from '../../lib/webVitalsAlerts';
import type { MediaItem } from '../../types/cms';
import { WebpBatchConverterCard } from './WebpBatchConverterCard';
import { CoreWebVitalsTrendChart } from './CoreWebVitalsTrendChart';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  clearPerfHistory,
  formatBytes,
  formatCls,
  formatDurationMs,
  formatVitalValue,
  getPerfSnapshot,
  getVitalProgressPercent,
  PERF_UPDATE_EVENT,
  rateVital,
  runLiveProbe,
  SLOW_IMAGE_BYTES,
  SLOW_IMAGE_MS,
  VITAL_META,
  VITAL_ORDER,
  type ImageTimingRecord,
  type PerfMonitorStore,
  type VitalRating,
} from '../../lib/webVitalsMonitor';

type ImageFilter = 'all' | 'slow' | 'cached';

function ratingLabel(rating: VitalRating): string {
  switch (rating) {
    case 'good':
      return 'Good';
    case 'needs-improvement':
      return 'Needs Work';
    case 'poor':
      return 'Poor';
    default:
      return 'Measuring';
  }
}

function ratingBadgeClasses(rating: VitalRating): string {
  switch (rating) {
    case 'good':
      return 'bg-[#F4F8F4] text-[#2D5F36] border-[#CFE1D2]';
    case 'needs-improvement':
      return 'bg-[#FFFBF2] text-[#6B4F1D] border-[#EBDCBA]';
    case 'poor':
      return 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]';
    default:
      return 'bg-[#FAF7F4] text-[#7B736C] border-[#E6DCD4]';
  }
}

function ratingBarClasses(rating: VitalRating): string {
  switch (rating) {
    case 'good':
      return 'bg-[#5C8A6B]';
    case 'needs-improvement':
      return 'bg-[#C49246]';
    case 'poor':
      return 'bg-[#B45353]';
    default:
      return 'bg-[#DFD5CA]';
  }
}

function imageBarColor(img: ImageTimingRecord): string {
  if (img.durationMs > SLOW_IMAGE_MS) return '#B45353';
  if (img.durationMs > 250) return '#C49246';
  return '#5C8A6B';
}

function formatThresholdTarget(key: (typeof VITAL_ORDER)[number]): string {
  const meta = VITAL_META[key];
  if (key === 'cls') return `Target ≤ ${meta.goodThreshold}`;
  return `Target ≤ ${formatDurationMs(meta.goodThreshold)}`;
}

interface PerformanceMonitorDashboardWidgetProps {
  mediaItems?: MediaItem[];
  onRefresh?: () => Promise<void>;
}

export function PerformanceMonitorDashboardWidget({
  mediaItems = [],
  onRefresh,
}: PerformanceMonitorDashboardWidgetProps) {
  const { firebaseUser } = useAuth();
  const [store, setStore] = useState<PerfMonitorStore>(() => getPerfSnapshot());
  const [imageFilter, setImageFilter] = useState<ImageFilter>('all');
  const [routeFilter, setRouteFilter] = useState<string>('all');
  const [probing, setProbing] = useState(false);

  // Email alert settings state
  const [alertPanelOpen, setAlertPanelOpen] = useState(false);
  const [alertConfig, setAlertConfig] = useState<CwvEmailAlertConfig>(() =>
    loadCwvAlertConfig(firebaseUser?.email || '')
  );
  const [emailProviderConfigured, setEmailProviderConfigured] = useState<boolean | null>(null);
  const [sendingAlert, setSendingAlert] = useState(false);
  const [alertNotice, setAlertNotice] = useState<string | null>(null);
  const [alertError, setAlertError] = useState<string | null>(null);
  const autoSendInFlightRef = useRef(false);

  useEffect(() => {
    if (firebaseUser?.email) {
      setAlertConfig((prev) =>
        prev.recipients.trim() ? prev : { ...prev, recipients: firebaseUser.email || '' }
      );
    }
  }, [firebaseUser?.email]);

  useEffect(() => {
    let active = true;
    void checkCwvEmailProviderStatus().then((configured) => {
      if (active) setEmailProviderConfigured(configured);
    });
    return () => {
      active = false;
    };
  }, []);

  const currentBreaches = useMemo(
    () => evaluateVitalBreaches(store, alertConfig),
    [store, alertConfig]
  );

  const persistAlertConfig = useCallback((next: CwvEmailAlertConfig) => {
    setAlertConfig(next);
    saveCwvAlertConfig(next);
  }, []);

  const dispatchAlertEmail = useCallback(
    async (kind: 'auto' | 'manual' | 'test', targetStore: PerfMonitorStore, cfg: CwvEmailAlertConfig) => {
      const recipients = parseRecipientsList(cfg.recipients);
      if (recipients.length === 0) {
        if (kind !== 'auto') {
          setAlertError('Enter at least one valid recipient email address.');
        }
        return;
      }
      const { breaches, signature } = evaluateVitalBreaches(targetStore, cfg);
      if (kind !== 'test' && breaches.length === 0) {
        if (kind === 'manual') {
          setAlertError('All watched Core Web Vitals are currently within Good thresholds.');
        }
        return;
      }

      const slowImages = buildSlowImageAlertPayload(targetStore.images);
      setSendingAlert(true);
      setAlertError(null);
      if (kind !== 'auto') setAlertNotice(null);

      try {
        const result = await sendCwvAlertEmail({
          recipients,
          breaches,
          slowImages,
          isTest: kind === 'test',
        });

        const entry: CwvAlertHistoryEntry = {
          id: `cwv-${Date.now()}`,
          sentAt: result.sentAt,
          kind,
          status: 'sent',
          metrics: breaches.map((b) => `${b.label} (${b.valueFormatted})`),
          detail:
            kind === 'test'
              ? `Test sent to ${result.recipients.join(', ')}`
              : `Sent to ${result.recipients.join(', ')}`,
        };

        const updated: CwvEmailAlertConfig = {
          ...cfg,
          lastSentAt: kind === 'test' ? cfg.lastSentAt : result.sentAt,
          lastSentSignature: kind === 'test' ? cfg.lastSentSignature : signature,
          history: [entry, ...cfg.history].slice(0, 10),
        };
        persistAlertConfig(updated);
        setAlertNotice(
          kind === 'test'
            ? `Test email sent to ${result.recipients.join(', ')}.`
            : `${kind === 'auto' ? 'Automated alert' : 'Alert'} emailed to ${result.recipients.join(', ')}.`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to send alert email.';
        const failEntry: CwvAlertHistoryEntry = {
          id: `cwv-${Date.now()}`,
          sentAt: new Date().toISOString(),
          kind,
          status: 'failed',
          metrics: breaches.map((b) => b.label),
          detail: msg.slice(0, 120),
        };
        persistAlertConfig({
          ...cfg,
          history: [failEntry, ...cfg.history].slice(0, 10),
        });
        setAlertError(msg);
      } finally {
        setSendingAlert(false);
      }
    },
    [persistAlertConfig]
  );

  // Trigger automated email alert when live vitals drop below configured threshold
  useEffect(() => {
    if (!alertConfig.enabled || emailProviderConfigured !== true) return;
    if (autoSendInFlightRef.current) return;
    if (!shouldAutoSendCwvAlert(currentBreaches.breaches, currentBreaches.signature, alertConfig)) {
      return;
    }

    autoSendInFlightRef.current = true;
    void dispatchAlertEmail('auto', store, alertConfig).finally(() => {
      autoSendInFlightRef.current = false;
    });
  }, [alertConfig, currentBreaches, emailProviderConfigured, store, dispatchAlertEmail]);

  useEffect(() => {
    // Run an initial scan so images loaded before opening the widget appear immediately
    setStore(runLiveProbe());

    const handleUpdate = () => {
      setStore(getPerfSnapshot());
    };
    window.addEventListener(PERF_UPDATE_EVENT, handleUpdate);
    return () => window.removeEventListener(PERF_UPDATE_EVENT, handleUpdate);
  }, []);

  const handleRefresh = () => {
    setProbing(true);
    const updated = runLiveProbe();
    setStore({ ...updated, vitals: { ...updated.vitals }, images: [...updated.images], routes: [...updated.routes] });
    window.setTimeout(() => setProbing(false), 350);
  };

  const handleClear = () => {
    const cleared = clearPerfHistory();
    setStore(cleared);
    setRouteFilter('all');
    setImageFilter('all');
  };

  const availableRoutes = useMemo(() => {
    const set = new Set<string>();
    store.routes.forEach((r) => set.add(r.route));
    store.images.forEach((img) => set.add(img.route));
    return Array.from(set).sort();
  }, [store.routes, store.images]);

  const filteredImages = useMemo(() => {
    return store.images
      .filter((img) => {
        if (routeFilter !== 'all' && img.route !== routeFilter) return false;
        if (imageFilter === 'slow') return img.isSlow;
        if (imageFilter === 'cached') return img.cached;
        return true;
      })
      .sort((a, b) => b.durationMs - a.durationMs);
  }, [store.images, routeFilter, imageFilter]);

  const scopedImages = useMemo(() => {
    return routeFilter === 'all'
      ? store.images
      : store.images.filter((img) => img.route === routeFilter);
  }, [store.images, routeFilter]);

  const imageSummary = useMemo(() => {
    const count = scopedImages.length;
    if (count === 0) {
      return { count: 0, avgMs: null as number | null, totalBytes: 0, cacheRate: 0, slowCount: 0 };
    }
    const totalMs = scopedImages.reduce((acc, img) => acc + img.durationMs, 0);
    const totalBytes = scopedImages.reduce((acc, img) => acc + (img.transferBytes || img.decodedBytes), 0);
    const cachedCount = scopedImages.filter((img) => img.cached).length;
    const slowCount = scopedImages.filter((img) => img.isSlow).length;
    return {
      count,
      avgMs: totalMs / count,
      totalBytes,
      cacheRate: Math.round((cachedCount / count) * 100),
      slowCount,
    };
  }, [scopedImages]);

  const chartData = useMemo(() => {
    return filteredImages.slice(0, 8).map((img) => ({
      name: img.label.length > 18 ? `${img.label.slice(0, 16)}…` : img.label,
      fullLabel: img.label,
      durationMs: img.durationMs,
      route: img.route,
      sizeLabel: img.cached ? 'Cached' : formatBytes(img.transferBytes || img.decodedBytes),
      color: imageBarColor(img),
    }));
  }, [filteredImages]);

  const overallScore = useMemo(() => {
    const ratings = VITAL_ORDER.map((k) => store.vitals[k]?.rating ?? 'pending').filter((r) => r !== 'pending');
    if (ratings.length === 0) return { score: null as number | null, label: 'Measuring', rating: 'pending' as VitalRating };
    const total = ratings.reduce((sum, r) => {
      if (r === 'good') return sum + 100;
      if (r === 'needs-improvement') return sum + 65;
      return sum + 30;
    }, 0);
    const avg = Math.round(total / ratings.length);
    const rating: VitalRating = avg >= 85 ? 'good' : avg >= 60 ? 'needs-improvement' : 'poor';
    const label = avg >= 85 ? 'Fast' : avg >= 60 ? 'Moderate' : 'Needs Optimization';
    return { score: avg, label, rating };
  }, [store.vitals]);

  const activeRouteSummary = useMemo(() => {
    if (routeFilter === 'all') return null;
    return store.routes.find((r) => r.route === routeFilter) ?? null;
  }, [store.routes, routeFilter]);

  return (
    <section
      id="performance-monitor-widget"
      className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-6 py-5 border-b border-[#EFE8E1] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#F4E8E5] text-[#A56572] flex items-center justify-center shrink-0">
            <Gauge className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                Performance &amp; Core Web Vitals
              </h2>
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border ${ratingBadgeClasses(
                  overallScore.rating
                )}`}
              >
                <Zap className="w-3 h-3" />
                {overallScore.score !== null
                  ? `${overallScore.score}/100 · ${overallScore.label}`
                  : overallScore.label}
              </span>
            </div>
            <p className="text-xs text-[#6B645E] mt-0.5">
              Live browser timings for Core Web Vitals and image loading speeds across visited routes. Stored in this browser only.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {availableRoutes.length > 0 && (
            <select
              value={routeFilter}
              onChange={(e) => setRouteFilter(e.target.value)}
              aria-label="Filter performance by route"
              className="px-3 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572] max-w-[200px]"
            >
              <option value="all">All visited routes ({availableRoutes.length})</option>
              {availableRoutes.map((route) => (
                <option key={route} value={route}>
                  {route}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setAlertPanelOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 border text-xs font-medium rounded-lg cursor-pointer ${
              alertPanelOpen || alertConfig.enabled
                ? 'bg-[#F4E8E5] border-[#D9A7B2] text-[#34312F]'
                : 'bg-white border-[#DFD5CA] text-[#5E5751] hover:bg-[#FAF7F4]'
            }`}
          >
            <Bell className="w-3.5 h-3.5 text-[#A56572]" />
            <span>{alertConfig.enabled ? 'Alerts On' : 'Email Alerts'}</span>
            {currentBreaches.breaches.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#9E3535] text-white text-[10px] font-semibold tabular-nums leading-none">
                {currentBreaches.breaches.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] text-[#5E5751] text-xs font-medium rounded-lg hover:bg-[#FAF7F4] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${probing ? 'animate-spin' : ''}`} />
            <span>Measure</span>
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] text-[#7B736C] text-xs font-medium rounded-lg hover:text-[#9E3535] hover:border-[#E5C6C6] cursor-pointer"
            title="Clear recorded browser performance history"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* Collapsible Automated Email Alerts Panel */}
      {alertPanelOpen && (
        <div className="px-6 py-5 bg-[#FAF7F4] border-b border-[#EFE8E1] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Mail className="w-4 h-4 text-[#A56572] mt-0.5 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-[#34312F]">
                  Automated Core Web Vitals Email Alerts
                </h3>
                <p className="text-xs text-[#6B645E] mt-0.5">
                  Send an email notification automatically when watched metrics drop below Google&apos;s Good thresholds.
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#34312F] cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={alertConfig.enabled}
                onChange={(e) =>
                  persistAlertConfig({ ...alertConfig, enabled: e.target.checked })
                }
                className="accent-[#A56572] w-4 h-4"
              />
              <span>{alertConfig.enabled ? 'Automated Alerts Enabled' : 'Enable Automated Alerts'}</span>
            </label>
          </div>

          {emailProviderConfigured === false && (
            <div className="p-3 bg-[#FFFBF2] border border-[#EBDCBA] rounded-lg text-xs text-[#6B4F1D]">
              Email delivery needs <strong>RESEND_API_KEY</strong> configured in Settings &rarr; Secrets before alerts can send. You can still configure your rules now.
            </div>
          )}

          {alertError && (
            <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
              {alertError}
            </div>
          )}

          {alertNotice && !alertError && (
            <div className="p-3 bg-[#F4F8F4] border border-[#CFE1D2] rounded-lg text-xs text-[#2D5F36]">
              {alertNotice}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-1">
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Recipient Emails (comma-separated)
              </label>
              <input
                type="text"
                value={alertConfig.recipients}
                onChange={(e) =>
                  setAlertConfig((prev) => ({ ...prev, recipients: e.target.value }))
                }
                onBlur={() => persistAlertConfig(alertConfig)}
                placeholder="team@softlifepicks.com"
                className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Alert Trigger Threshold
              </label>
              <select
                value={alertConfig.alertOnSeverity}
                onChange={(e) =>
                  persistAlertConfig({
                    ...alertConfig,
                    alertOnSeverity: e.target.value as CwvAlertSeverity,
                  })
                }
                className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
              >
                <option value="needs-improvement">Below Good (Needs Work &amp; Poor)</option>
                <option value="poor">Critical Only (Poor)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                Minimum Cooldown
              </label>
              <select
                value={alertConfig.cooldownMinutes}
                onChange={(e) =>
                  persistAlertConfig({
                    ...alertConfig,
                    cooldownMinutes: Number(e.target.value) || 60,
                  })
                }
                className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
              >
                <option value={15}>Every 15 minutes</option>
                <option value={60}>Every 1 hour</option>
                <option value={240}>Every 4 hours</option>
                <option value={1440}>Once every 24 hours</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-[#7B736C] mr-1">Watched metrics:</span>
              {VITAL_ORDER.map((key) => {
                const active = alertConfig.watchedMetrics[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() =>
                      persistAlertConfig({
                        ...alertConfig,
                        watchedMetrics: {
                          ...alertConfig.watchedMetrics,
                          [key]: !active,
                        },
                      })
                    }
                    className={`px-2 py-0.5 rounded-md border font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#34312F] text-white border-[#34312F]'
                        : 'bg-white text-[#7B736C] border-[#DFD5CA]'
                    }`}
                  >
                    {VITAL_META[key].label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={sendingAlert}
                onClick={() => void dispatchAlertEmail('test', store, alertConfig)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] text-[#34312F] text-xs font-medium rounded-lg hover:bg-[#F3ECE6] disabled:opacity-60 cursor-pointer"
              >
                {sendingAlert ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
                <span>Send Test</span>
              </button>
              <button
                type="button"
                disabled={sendingAlert || currentBreaches.breaches.length === 0}
                onClick={() => void dispatchAlertEmail('manual', store, alertConfig)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#A56572] text-white text-xs font-medium rounded-lg hover:bg-[#925562] disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send Alert Now ({currentBreaches.breaches.length})</span>
              </button>
            </div>
          </div>

          {alertConfig.history.length > 0 && (
            <div className="pt-3 border-t border-[#EAE1D8] space-y-1.5">
              <p className="text-[11px] font-medium text-[#7B736C]">Recent Alert Activity</p>
              <div className="space-y-1 max-h-28 overflow-y-auto">
                {alertConfig.history.slice(0, 5).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-white border border-[#EFE8E1] rounded-lg px-3 py-1.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium uppercase ${
                          entry.status === 'sent'
                            ? 'bg-[#F4F8F4] text-[#2D5F36]'
                            : 'bg-[#FDF2F2] text-[#9E3535]'
                        }`}
                      >
                        {entry.kind} · {entry.status}
                      </span>
                      <span className="text-[#34312F] truncate">
                        {entry.metrics.length > 0 ? entry.metrics.join(', ') : entry.detail}
                      </span>
                    </div>
                    <span className="text-[#8C715B] tabular-nums shrink-0">
                      {new Date(entry.sentAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5 Core Web Vitals KPI Tiles */}
      <div className="px-6 py-5 border-b border-[#EFE8E1]">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
          {VITAL_ORDER.map((key) => {
            const meta = VITAL_META[key];
            const latest = store.vitals[key];
            const routeValue = activeRouteSummary
              ? key === 'lcp'
                ? activeRouteSummary.lcpMs
                : key === 'fcp'
                ? activeRouteSummary.fcpMs
                : key === 'ttfb'
                ? activeRouteSummary.ttfbMs
                : key === 'cls'
                ? activeRouteSummary.clsValue
                : activeRouteSummary.inpMs
              : null;
            const displayValue = activeRouteSummary ? routeValue : latest?.value ?? null;
            const displayRating = activeRouteSummary
              ? rateVital(key, routeValue)
              : latest?.rating ?? 'pending';
            const progress = getVitalProgressPercent(key, displayValue);

            if (key === 'lcp' || key === 'fcp') {
              const isLcp = key === 'lcp';
              const thresholdDeltaMs =
                displayValue !== null ? Math.round(displayValue - meta.goodThreshold) : null;
              const deltaText =
                thresholdDeltaMs === null
                  ? formatThresholdTarget(key)
                  : thresholdDeltaMs <= 0
                  ? `${formatDurationMs(Math.abs(thresholdDeltaMs))} faster than ${formatDurationMs(meta.goodThreshold)}`
                  : `+${formatDurationMs(thresholdDeltaMs)} over ${formatDurationMs(meta.goodThreshold)}`;
              const measuredRoute = activeRouteSummary?.route ?? latest?.route ?? null;
              const lcpElement = isLcp
                ? activeRouteSummary?.lcpElement ?? latest?.element ?? null
                : null;
              const isFilteredToThisRoute = measuredRoute !== null && routeFilter === measuredRoute;
              const goodMarkerPct = Math.round(
                (meta.goodThreshold / (meta.poorThreshold * 1.25)) * 100
              );
              const surfaceClass =
                displayRating === 'good'
                  ? 'border-[#CFE1D2] bg-[#F4F8F4]'
                  : displayRating === 'needs-improvement'
                  ? 'border-[#EBDCBA] bg-[#FFFBF2]'
                  : displayRating === 'poor'
                  ? 'border-[#F1D5D5] bg-[#FDF2F2]'
                  : 'border-[#E6DCD4] bg-[#FAF7F4]';
              const deltaColor =
                thresholdDeltaMs === null
                  ? 'text-[#7B736C]'
                  : thresholdDeltaMs <= 0
                  ? 'text-[#2D5F36]'
                  : displayRating === 'poor'
                  ? 'text-[#9E3535]'
                  : 'text-[#6B4F1D]';
              const tipText =
                displayRating === 'needs-improvement' || displayRating === 'poor'
                  ? isLcp
                    ? lcpElement?.startsWith('img')
                      ? 'Optimize & preload this LCP image as WebP.'
                      : 'Keep hero media preloaded and critical CSS light.'
                    : 'Defer non-critical scripts and preload fonts.'
                  : null;

              return (
                <div
                  key={key}
                  className={`border rounded-xl p-3.5 flex flex-col justify-between gap-2.5 transition-colors ${surfaceClass}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <span
                        className={`mt-0.5 w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${
                          isLcp
                            ? 'bg-[#F4E8E5] text-[#A56572]'
                            : 'bg-[#EFE8E1] text-[#6B5A4C]'
                        }`}
                        aria-hidden="true"
                      >
                        {isLcp ? <ImageIcon className="w-3.5 h-3.5" /> : <Zap className="w-3.5 h-3.5" />}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold tracking-wide text-[#34312F]">
                          {meta.label}
                        </p>
                        <p className="text-[10px] text-[#7B736C] leading-tight mt-0.5">
                          {meta.fullName}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-medium px-1.5 py-0.5 rounded border whitespace-nowrap shrink-0 ${ratingBadgeClasses(
                        displayRating
                      )}`}
                    >
                      {ratingLabel(displayRating)}
                    </span>
                  </div>

                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="font-serif text-[26px] font-semibold text-[#34312F] tabular-nums leading-none">
                        {formatVitalValue(key, displayValue)}
                      </p>
                      {measuredRoute && (
                        <button
                          type="button"
                          onClick={() =>
                            setRouteFilter(isFilteredToThisRoute ? 'all' : measuredRoute)
                          }
                          title={
                            isFilteredToThisRoute
                              ? 'Clear route filter'
                              : `Filter metrics to ${measuredRoute}`
                          }
                          className={`text-[10px] font-medium px-1.5 py-0.5 rounded border truncate max-w-[96px] cursor-pointer transition-colors ${
                            isFilteredToThisRoute
                              ? 'bg-[#34312F] text-white border-[#34312F]'
                              : 'bg-white text-[#6B645E] border-[#DFD5CA] hover:border-[#A56572] hover:text-[#34312F]'
                          }`}
                        >
                          {measuredRoute}
                        </button>
                      )}
                    </div>

                    <div
                      className="relative mt-2 h-1.5 w-full rounded-full bg-[#EAE1D8] overflow-visible"
                      title={`Good target ≤ ${formatDurationMs(meta.goodThreshold)}`}
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${ratingBarClasses(
                          displayRating
                        )}`}
                        style={{ width: `${progress}%` }}
                      />
                      <span
                        aria-hidden="true"
                        className="absolute -top-0.5 -bottom-0.5 w-[2px] rounded-full bg-[#34312F]/45"
                        style={{ left: `${goodMarkerPct}%` }}
                      />
                    </div>

                    <p className={`text-[10px] font-medium mt-1.5 tabular-nums ${deltaColor}`}>
                      {deltaText}
                    </p>

                    {lcpElement && (
                      <p
                        className="text-[10px] text-[#7B736C] mt-1 truncate"
                        title={`LCP element: ${lcpElement}`}
                      >
                        Element: <span className="text-[#5E5751]">{lcpElement}</span>
                      </p>
                    )}

                    {tipText && (
                      <p className="text-[10px] text-[#6B4F1D] mt-1 pt-1 border-t border-[#EAE1D8] leading-snug">
                        {tipText}
                      </p>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <div
                key={key}
                className="bg-[#FAF7F4] border border-[#EFE8E1] rounded-xl p-3.5 flex flex-col justify-between gap-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold tracking-wide text-[#5E5751]">
                      {meta.label}
                    </p>
                    <p className="text-[10px] text-[#8C715B] leading-tight mt-0.5">
                      {meta.fullName}
                    </p>
                  </div>
                  <span
                    className={`text-[10px] font-medium px-1.5 py-0.5 rounded border whitespace-nowrap ${ratingBadgeClasses(
                      displayRating
                    )}`}
                  >
                    {ratingLabel(displayRating)}
                  </span>
                </div>

                <div>
                  <p className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums leading-none">
                    {formatVitalValue(key, displayValue)}
                  </p>
                  <div className="mt-2 h-1.5 w-full rounded-full bg-[#EAE1D8] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${ratingBarClasses(
                        displayRating
                      )}`}
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <p className="text-[10px] text-[#7B736C] mt-1.5">
                    {displayValue === null && key === 'inp'
                      ? 'Waiting for tap/click'
                      : formatThresholdTarget(key)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Historical Weekly Core Web Vitals Trend Chart (LCP / FID / CLS) */}
      <CoreWebVitalsTrendChart
        weeklyHistory={store.weeklyHistory}
        onLoggedSnapshot={(updated) =>
          setStore({
            ...updated,
            vitals: { ...updated.vitals },
            images: [...updated.images],
            routes: [...updated.routes],
            weeklyHistory: [...updated.weeklyHistory],
          })
        }
      />

      {/* Image Loading Speeds Section */}
      <div className="px-6 py-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-[#8C715B]" />
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">
              Image Loading Speeds
            </h3>
            <span className="text-[11px] text-[#8C715B]">
              Slow threshold: &gt;{SLOW_IMAGE_MS}ms or &gt;{Math.round(SLOW_IMAGE_BYTES / 1024)}KB
            </span>
          </div>

          <div className="inline-flex rounded-lg border border-[#DFD5CA] bg-[#FAF7F4] p-0.5 text-[11px] self-start sm:self-auto">
            {(
              [
                { id: 'all', label: `All (${scopedImages.length})` },
                { id: 'slow', label: `Slow (${imageSummary.slowCount})` },
                { id: 'cached', label: 'Cached' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setImageFilter(tab.id)}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                  imageFilter === tab.id
                    ? 'bg-white text-[#34312F] shadow-xs'
                    : 'text-[#6B645E] hover:text-[#34312F]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="border border-[#EFE8E1] rounded-lg px-3.5 py-2.5">
            <p className="text-[10px] text-[#7B736C] uppercase tracking-wider">Tracked</p>
            <p className="font-serif text-xl font-semibold text-[#34312F] tabular-nums mt-0.5">
              {imageSummary.count}
            </p>
          </div>
          <div className="border border-[#EFE8E1] rounded-lg px-3.5 py-2.5">
            <p className="text-[10px] text-[#7B736C] uppercase tracking-wider">Avg Load</p>
            <p className="font-serif text-xl font-semibold text-[#34312F] tabular-nums mt-0.5">
              {formatDurationMs(imageSummary.avgMs)}
            </p>
          </div>
          <div className="border border-[#EFE8E1] rounded-lg px-3.5 py-2.5">
            <p className="text-[10px] text-[#7B736C] uppercase tracking-wider">Total Size</p>
            <p className="font-serif text-xl font-semibold text-[#34312F] tabular-nums mt-0.5">
              {formatBytes(imageSummary.totalBytes)}
            </p>
          </div>
          <div className="border border-[#EFE8E1] rounded-lg px-3.5 py-2.5">
            <p className="text-[10px] text-[#7B736C] uppercase tracking-wider">Cache Hit</p>
            <p className="font-serif text-xl font-semibold text-[#2D5F36] tabular-nums mt-0.5">
              {imageSummary.cacheRate}%
            </p>
          </div>
          <div className="border border-[#EFE8E1] rounded-lg px-3.5 py-2.5 col-span-2 sm:col-span-1">
            <p className="text-[10px] text-[#7B736C] uppercase tracking-wider">Slow Images</p>
            <p
              className={`font-serif text-xl font-semibold tabular-nums mt-0.5 ${
                imageSummary.slowCount > 0 ? 'text-[#9E3535]' : 'text-[#2D5F36]'
              }`}
            >
              {imageSummary.slowCount}
            </p>
          </div>
        </div>

        {/* Chart + Table */}
        {filteredImages.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DFD5CA] bg-[#FAF7F4]/60 px-6 py-8 text-center">
            <Activity className="w-5 h-5 text-[#8C715B] mx-auto mb-2" />
            <p className="text-sm font-medium text-[#34312F]">
              {scopedImages.length === 0
                ? 'No image timings captured yet'
                : 'No images match the current filter'}
            </p>
            <p className="text-xs text-[#7B736C] mt-1 max-w-md mx-auto">
              {scopedImages.length === 0
                ? 'Visit the home page, a product review, or a campaign landing page to record real-time Core Web Vitals and image load speeds.'
                : 'Switch back to All to inspect every recorded image asset.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Slowest Images Bar Chart */}
            <div className="xl:col-span-5 bg-[#FAF7F4]/60 border border-[#EFE8E1] rounded-xl p-4">
              <p className="text-xs font-medium text-[#5E5751] mb-3">
                Slowest Images (ms)
              </p>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#EAE1D8" horizontal={false} />
                    <XAxis
                      type="number"
                      tick={{ fontSize: 10, fill: '#7B736C' }}
                      axisLine={{ stroke: '#DFD5CA' }}
                      tickLine={false}
                      unit="ms"
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={106}
                      tick={{ fontSize: 10, fill: '#5E5751' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(165, 101, 114, 0.08)' }}
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#EAE1D8',
                        borderRadius: '10px',
                        fontSize: '12px',
                        color: '#34312F',
                      }}
                      formatter={(value: unknown) => [`${Math.round(Number(value) || 0)} ms`, 'Load Time']}
                      labelFormatter={(label: unknown, payload) => {
                        const row = payload?.[0]?.payload as { fullLabel?: string; sizeLabel?: string } | undefined;
                        return row ? `${row.fullLabel} (${row.sizeLabel})` : String(label);
                      }}
                    />
                    <Bar dataKey="durationMs" radius={[0, 4, 4, 0]} maxBarSize={18}>
                      {chartData.map((entry, idx) => (
                        <Cell key={`${entry.name}-${idx}`} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Detailed Image Table */}
            <div className="xl:col-span-7 border border-[#EFE8E1] rounded-xl overflow-hidden">
              <div className="max-h-68 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[#FAF7F4] border-b border-[#EFE8E1] text-[10px] uppercase tracking-wider text-[#7B736C]">
                    <tr>
                      <th className="px-3.5 py-2.5 font-medium">Image Asset</th>
                      <th className="px-3 py-2.5 font-medium hidden sm:table-cell">Route</th>
                      <th className="px-3 py-2.5 font-medium text-right">Size</th>
                      <th className="px-3 py-2.5 font-medium text-right">Load</th>
                      <th className="px-3.5 py-2.5 font-medium text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3ECE6]">
                    {filteredImages.slice(0, 20).map((img) => {
                      const sizeBytes = img.transferBytes || img.decodedBytes;
                      return (
                        <tr key={img.id} className="hover:bg-[#FAF7F4]/60">
                          <td className="px-3.5 py-2.5 min-w-0 max-w-[210px]">
                            <p className="font-medium text-[#34312F] truncate" title={img.url}>
                              {img.label}
                            </p>
                            <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-[#8C715B]">
                              <span>{img.host}</span>
                              <span>·</span>
                              <span className="font-medium">{img.format}</span>
                              {img.cached && (
                                <span className="px-1 rounded bg-[#F4F8F4] text-[#2D5F36] border border-[#CFE1D2]">
                                  Cached
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-[#6B645E] hidden sm:table-cell max-w-[130px] truncate">
                            {img.route}
                          </td>
                          <td className="px-3 py-2.5 text-right text-[#5E5751] tabular-nums whitespace-nowrap">
                            {img.cached ? '0 KB (cache)' : formatBytes(sizeBytes)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-medium text-[#34312F] tabular-nums whitespace-nowrap">
                            {formatDurationMs(img.durationMs)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                            <span
                              className={`inline-block text-[10px] font-medium px-1.5 py-0.5 rounded border ${
                                img.isSlow
                                  ? 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]'
                                  : img.durationMs > 250
                                  ? 'bg-[#FFFBF2] text-[#6B4F1D] border-[#EBDCBA]'
                                  : 'bg-[#F4F8F4] text-[#2D5F36] border-[#CFE1D2]'
                              }`}
                            >
                              {img.isSlow ? 'Slow' : img.durationMs > 250 ? 'Fair' : 'Fast'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Route Breakdown */}
        {store.routes.length > 0 && (
          <div className="pt-2 border-t border-[#F3ECE6]">
            <p className="text-[11px] font-medium text-[#7B736C] mb-2.5">
              Visited Routes Snapshot
            </p>
            <div className="flex flex-wrap gap-2">
              {store.routes.slice(0, 6).map((r) => {
                const isSelected = routeFilter === r.route;
                return (
                  <button
                    key={r.route}
                    type="button"
                    onClick={() => setRouteFilter(isSelected ? 'all' : r.route)}
                    className={`px-3 py-1.5 rounded-lg border text-left text-[11px] transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#F4E8E5] border-[#D9A7B2] text-[#34312F]'
                        : 'bg-[#FAF7F4] border-[#EFE8E1] text-[#5E5751] hover:border-[#D9C9BC]'
                    }`}
                  >
                    <span className="font-medium text-[#34312F]">{r.route}</span>
                    <span className="text-[#8C715B] ml-2 tabular-nums">
                      LCP {formatDurationMs(r.lcpMs)} · CLS {formatCls(r.clsValue)} · {r.imageCount} img
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Embedded One-Click WebP Batch Converter */}
        {mediaItems.length > 0 && (
          <div className="pt-3 border-t border-[#F3ECE6]">
            <WebpBatchConverterCard
              mediaItems={mediaItems}
              onRefresh={onRefresh}
              compact
            />
          </div>
        )}
      </div>
    </section>
  );
}
