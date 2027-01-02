export type VitalMetricKey = 'lcp' | 'inp' | 'cls' | 'fcp' | 'ttfb';
export type VitalRating = 'good' | 'needs-improvement' | 'poor' | 'pending';

export interface VitalMeasurement {
  value: number;
  rating: VitalRating;
  updatedAt: number;
  route: string;
  element?: string;
}

export interface ImageTimingRecord {
  id: string;
  url: string;
  label: string;
  host: string;
  format: string;
  route: string;
  durationMs: number;
  transferBytes: number;
  decodedBytes: number;
  cached: boolean;
  isSlow: boolean;
  recordedAt: number;
}

export interface RoutePerfSnapshot {
  route: string;
  lcpMs: number | null;
  fcpMs: number | null;
  ttfbMs: number | null;
  clsValue: number | null;
  inpMs: number | null;
  imageCount: number;
  avgImageMs: number | null;
  slowImageCount: number;
  totalImageBytes: number;
  updatedAt: number;
  lcpElement?: string;
}

export interface WeeklyVitalSnapshot {
  weekKey: string;
  weekLabel: string;
  weekStartMs: number;
  lcpMs: number | null;
  lcpSamples: number;
  fidMs: number | null;
  fidSamples: number;
  clsValue: number | null;
  clsSamples: number;
  inpMs: number | null;
  inpSamples: number;
  sampleCount: number;
  updatedAt: number;
}

export interface PerfMonitorStore {
  vitals: Record<VitalMetricKey, VitalMeasurement | null>;
  latestFidMs: number | null;
  images: ImageTimingRecord[];
  routes: RoutePerfSnapshot[];
  weeklyHistory: WeeklyVitalSnapshot[];
  lastProbeAt: number;
  activeRoute: string;
}

export interface VitalMeta {
  key: VitalMetricKey;
  label: string;
  fullName: string;
  unit: string;
  goodThreshold: number;
  poorThreshold: number;
  description: string;
}

export const VITAL_META: Record<VitalMetricKey, VitalMeta> = {
  lcp: {
    key: 'lcp',
    label: 'LCP',
    fullName: 'Largest Contentful Paint',
    unit: 'ms',
    goodThreshold: 2500,
    poorThreshold: 4000,
    description: 'Loading speed of main hero content',
  },
  inp: {
    key: 'inp',
    label: 'INP',
    fullName: 'Interaction to Next Paint',
    unit: 'ms',
    goodThreshold: 200,
    poorThreshold: 500,
    description: 'Responsiveness to taps and clicks',
  },
  cls: {
    key: 'cls',
    label: 'CLS',
    fullName: 'Cumulative Layout Shift',
    unit: '',
    goodThreshold: 0.1,
    poorThreshold: 0.25,
    description: 'Visual stability while loading',
  },
  fcp: {
    key: 'fcp',
    label: 'FCP',
    fullName: 'First Contentful Paint',
    unit: 'ms',
    goodThreshold: 1800,
    poorThreshold: 3000,
    description: 'Time until first text or image renders',
  },
  ttfb: {
    key: 'ttfb',
    label: 'TTFB',
    fullName: 'Time to First Byte',
    unit: 'ms',
    goodThreshold: 800,
    poorThreshold: 1800,
    description: 'Initial server response latency',
  },
};

export const VITAL_ORDER: VitalMetricKey[] = ['lcp', 'inp', 'cls', 'fcp', 'ttfb'];
export const PERF_UPDATE_EVENT = 'slp:perf-updated';
const STORAGE_KEY = 'slp_perf_monitor_v1';
const MAX_IMAGES = 50;
const MAX_ROUTES = 25;
const MAX_WEEKS = 16;
export const SLOW_IMAGE_MS = 500;
export const SLOW_IMAGE_BYTES = 250 * 1024;
export const FID_GOOD_MS = 100;
export const FID_POOR_MS = 300;

function getWeekMeta(timestamp = Date.now()): { weekKey: string; weekLabel: string; weekStartMs: number } {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  const day = date.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diffToMonday);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const dayStr = String(date.getDate()).padStart(2, '0');
  const weekKey = `${year}-${month}-${dayStr}`;
  const weekLabel = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return { weekKey, weekLabel, weekStartMs: date.getTime() };
}

function emptyStore(): PerfMonitorStore {
  return {
    vitals: { lcp: null, inp: null, cls: null, fcp: null, ttfb: null },
    latestFidMs: null,
    images: [],
    routes: [],
    weeklyHistory: [],
    lastProbeAt: Date.now(),
    activeRoute: typeof window !== 'undefined' ? window.location.pathname || '/' : '/',
  };
}

export function rateVital(key: VitalMetricKey, value: number | null | undefined): VitalRating {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'pending';
  const meta = VITAL_META[key];
  if (value <= meta.goodThreshold) return 'good';
  if (value <= meta.poorThreshold) return 'needs-improvement';
  return 'poor';
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(ms >= 10000 ? 1 : 2)}s`;
  }
  return `${Math.round(ms)}ms`;
}

export function formatCls(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toFixed(3);
}

export function formatVitalValue(key: VitalMetricKey, value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return key === 'cls' ? formatCls(value) : formatDurationMs(value);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round(bytes)} B`;
}

export function getVitalProgressPercent(key: VitalMetricKey, value: number | null | undefined): number {
  if (value === null || value === undefined || !Number.isFinite(value)) return 0;
  const maxScale = VITAL_META[key].poorThreshold * 1.25;
  if (maxScale <= 0) return 0;
  return Math.max(4, Math.min(100, (value / maxScale) * 100));
}

export function loadPerfStore(): PerfMonitorStore {
  if (typeof window === 'undefined') return emptyStore();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<PerfMonitorStore>;
    return {
      vitals: {
        lcp: parsed.vitals?.lcp ?? null,
        inp: parsed.vitals?.inp ?? null,
        cls: parsed.vitals?.cls ?? null,
        fcp: parsed.vitals?.fcp ?? null,
        ttfb: parsed.vitals?.ttfb ?? null,
      },
      latestFidMs: typeof parsed.latestFidMs === 'number' ? parsed.latestFidMs : null,
      images: Array.isArray(parsed.images) ? parsed.images.slice(0, MAX_IMAGES) : [],
      routes: Array.isArray(parsed.routes) ? parsed.routes.slice(0, MAX_ROUTES) : [],
      weeklyHistory: Array.isArray(parsed.weeklyHistory) ? parsed.weeklyHistory.slice(-MAX_WEEKS) : [],
      lastProbeAt: typeof parsed.lastProbeAt === 'number' ? parsed.lastProbeAt : Date.now(),
      activeRoute: typeof parsed.activeRoute === 'string' ? parsed.activeRoute : window.location.pathname || '/',
    };
  } catch {
    return emptyStore();
  }
}

let memoryStore: PerfMonitorStore | null = null;
let saveTimer: number | null = null;
let collectorStarted = false;
let currentRoute = '/';
let clsSessionValue = 0;
let clsSessionEntries: number[] = [];
let clsLastEntryTime = -Infinity;
let clsFirstEntryTime = -Infinity;
let clsMaxSession = 0;
let maxInpDuration = 0;

function getStore(): PerfMonitorStore {
  if (!memoryStore) {
    memoryStore = loadPerfStore();
  }
  return memoryStore;
}

function dispatchUpdate(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(PERF_UPDATE_EVENT));
  } catch {
    // ignore dispatch errors in restricted environments
  }
}

function schedulePersist(): void {
  if (typeof window === 'undefined') return;
  dispatchUpdate();
  if (saveTimer !== null) return;
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(getStore()));
    } catch {
      // ignore storage quota errors
    }
  }, 600);
}

function isImageResourceEntry(entry: PerformanceResourceTiming): boolean {
  if (entry.initiatorType === 'img' || entry.initiatorType === 'css') {
    const clean = entry.name.split('?')[0].toLowerCase();
    if (entry.initiatorType === 'img') return true;
    return /\.(avif|webp|png|jpe?g|gif|svg)$/i.test(clean);
  }
  const lower = entry.name.toLowerCase();
  if (lower.startsWith('data:image/')) return false;
  if (
    lower.includes('images.unsplash.com') ||
    lower.includes('firebasestorage.googleapis.com') ||
    /\.(avif|webp|png|jpe?g|gif)(\?|$)/i.test(lower)
  ) {
    return true;
  }
  return false;
}

function extractImageMeta(rawUrl: string): { label: string; host: string; format: string } {
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    const host = parsed.hostname.replace(/^www\./, '');
    const pathParts = parsed.pathname.split('/').filter(Boolean);
    const rawName = pathParts[pathParts.length - 1] || host;
    const label = rawName.length > 34 ? `${rawName.slice(0, 31)}...` : rawName;

    const fmParam = parsed.searchParams.get('fm');
    if (fmParam) {
      return { label, host, format: fmParam.toUpperCase() };
    }
    const extMatch = parsed.pathname.match(/\.([a-zA-Z0-9]{2,5})$/);
    if (extMatch) {
      return { label, host, format: extMatch[1].toUpperCase() };
    }
    if (host.includes('unsplash.com')) {
      return { label, host: 'unsplash.com', format: 'AUTO' };
    }
    return { label, host, format: 'IMG' };
  } catch {
    return {
      label: rawUrl.slice(-30) || 'image',
      host: 'unknown',
      format: 'IMG',
    };
  }
}

function normalizeImageKey(url: string, route: string): string {
  return `${route}::${url}`;
}

function ensureRouteSnapshot(store: PerfMonitorStore, route: string): RoutePerfSnapshot {
  let snap = store.routes.find((r) => r.route === route);
  if (!snap) {
    snap = {
      route,
      lcpMs: null,
      fcpMs: null,
      ttfbMs: null,
      clsValue: null,
      inpMs: null,
      imageCount: 0,
      avgImageMs: null,
      slowImageCount: 0,
      totalImageBytes: 0,
      updatedAt: Date.now(),
    };
    store.routes.unshift(snap);
    if (store.routes.length > MAX_ROUTES) {
      store.routes = store.routes.slice(0, MAX_ROUTES);
    }
  }
  return snap;
}

function recomputeRouteImageStats(store: PerfMonitorStore, route: string): void {
  const routeImages = store.images.filter((img) => img.route === route);
  if (routeImages.length === 0) return;
  const snap = ensureRouteSnapshot(store, route);
  const totalMs = routeImages.reduce((sum, img) => sum + img.durationMs, 0);
  snap.imageCount = routeImages.length;
  snap.avgImageMs = totalMs / routeImages.length;
  snap.slowImageCount = routeImages.filter((img) => img.isSlow).length;
  snap.totalImageBytes = routeImages.reduce((sum, img) => sum + (img.transferBytes || img.decodedBytes), 0);
  snap.updatedAt = Date.now();
}

function ensureWeeklyBucket(store: PerfMonitorStore, timestamp = Date.now()): WeeklyVitalSnapshot {
  const { weekKey, weekLabel, weekStartMs } = getWeekMeta(timestamp);
  let bucket = store.weeklyHistory.find((w) => w.weekKey === weekKey);
  if (!bucket) {
    bucket = {
      weekKey,
      weekLabel,
      weekStartMs,
      lcpMs: null,
      lcpSamples: 0,
      fidMs: null,
      fidSamples: 0,
      clsValue: null,
      clsSamples: 0,
      inpMs: null,
      inpSamples: 0,
      sampleCount: 0,
      updatedAt: timestamp,
    };
    store.weeklyHistory.push(bucket);
    store.weeklyHistory.sort((a, b) => a.weekStartMs - b.weekStartMs);
    if (store.weeklyHistory.length > MAX_WEEKS) {
      store.weeklyHistory = store.weeklyHistory.slice(-MAX_WEEKS);
    }
  }
  return bucket;
}

function recordWeeklyMetric(
  store: PerfMonitorStore,
  metric: 'lcp' | 'fid' | 'cls' | 'inp',
  value: number,
  timestamp = Date.now()
): void {
  if (!Number.isFinite(value) || value < 0) return;
  const bucket = ensureWeeklyBucket(store, timestamp);
  if (metric === 'lcp') {
    const n = bucket.lcpSamples;
    bucket.lcpMs = bucket.lcpMs === null ? value : (bucket.lcpMs * n + value) / (n + 1);
    bucket.lcpSamples = n + 1;
  } else if (metric === 'fid') {
    const n = bucket.fidSamples;
    bucket.fidMs = bucket.fidMs === null ? value : (bucket.fidMs * n + value) / (n + 1);
    bucket.fidSamples = n + 1;
  } else if (metric === 'cls') {
    const n = bucket.clsSamples;
    bucket.clsValue = bucket.clsValue === null ? value : (bucket.clsValue * n + value) / (n + 1);
    bucket.clsSamples = n + 1;
  } else if (metric === 'inp') {
    const n = bucket.inpSamples;
    bucket.inpMs = bucket.inpMs === null ? value : (bucket.inpMs * n + value) / (n + 1);
    bucket.inpSamples = n + 1;
  }
  bucket.sampleCount += 1;
  bucket.updatedAt = timestamp;
}

export function logCurrentWeeklySnapshot(): PerfMonitorStore {
  const store = getStore();
  const now = Date.now();
  if (store.vitals.lcp) recordWeeklyMetric(store, 'lcp', store.vitals.lcp.value, now);
  if (store.latestFidMs !== null) recordWeeklyMetric(store, 'fid', store.latestFidMs, now);
  if (store.vitals.cls) recordWeeklyMetric(store, 'cls', store.vitals.cls.value, now);
  if (store.vitals.inp) recordWeeklyMetric(store, 'inp', store.vitals.inp.value, now);
  store.lastProbeAt = now;
  schedulePersist();
  return store;
}

function describeLcpElement(entry: PerformanceEntry): string | undefined {
  const lcpEntry = entry as PerformanceEntry & { element?: Element | null; url?: string };
  if (lcpEntry.url) {
    try {
      const parsed = new URL(lcpEntry.url, window.location.origin);
      const parts = parsed.pathname.split('/').filter(Boolean);
      const name = parts[parts.length - 1] || parsed.hostname;
      const short = name.length > 28 ? `${name.slice(0, 25)}...` : name;
      return `img · ${short}`;
    } catch {
      return 'img';
    }
  }
  const el = lcpEntry.element;
  if (el && typeof el.tagName === 'string') {
    const tag = el.tagName.toLowerCase();
    const rawText = (el.textContent || '').trim().replace(/\s+/g, ' ');
    if (rawText) {
      const snippet = rawText.length > 24 ? `${rawText.slice(0, 22)}...` : rawText;
      return `${tag} · "${snippet}"`;
    }
    return tag;
  }
  return undefined;
}

function updateVital(key: VitalMetricKey, value: number, route: string, element?: string): void {
  if (!Number.isFinite(value) || value < 0) return;
  const store = getStore();
  const now = Date.now();
  store.vitals[key] = {
    value,
    rating: rateVital(key, value),
    updatedAt: now,
    route,
    ...(element ? { element } : {}),
  };
  const snap = ensureRouteSnapshot(store, route);
  if (key === 'lcp') {
    snap.lcpMs = value;
    if (element) snap.lcpElement = element;
    recordWeeklyMetric(store, 'lcp', value, now);
  }
  if (key === 'fcp') snap.fcpMs = value;
  if (key === 'ttfb') snap.ttfbMs = value;
  if (key === 'cls') {
    snap.clsValue = value;
    recordWeeklyMetric(store, 'cls', value, now);
  }
  if (key === 'inp') {
    snap.inpMs = value;
    recordWeeklyMetric(store, 'inp', value, now);
  }
  snap.updatedAt = now;
  store.lastProbeAt = now;
  schedulePersist();
}

function ingestImageEntries(entries: PerformanceResourceTiming[], route: string): boolean {
  if (entries.length === 0) return false;
  const store = getStore();
  const byId = new Map<string, ImageTimingRecord>();
  for (const existing of store.images) {
    byId.set(existing.id, existing);
  }

  let changed = false;
  const now = Date.now();

  for (const entry of entries) {
    if (!isImageResourceEntry(entry)) continue;
    if (!entry.name || entry.name.startsWith('data:')) continue;
    const durationMs = Math.max(0, Math.round(entry.duration));
    const transferBytes = Math.max(0, entry.transferSize || 0);
    const decodedBytes = Math.max(0, entry.decodedBodySize || entry.encodedBodySize || 0);
    const cached = transferBytes === 0 && decodedBytes > 0;
    const effectiveBytes = transferBytes > 0 ? transferBytes : decodedBytes;
    const isSlow = durationMs > SLOW_IMAGE_MS || effectiveBytes > SLOW_IMAGE_BYTES;
    const { label, host, format } = extractImageMeta(entry.name);
    const id = normalizeImageKey(entry.name, route);

    const prev = byId.get(id);
    if (!prev || durationMs !== prev.durationMs || effectiveBytes !== (prev.transferBytes || prev.decodedBytes)) {
      byId.set(id, {
        id,
        url: entry.name,
        label,
        host,
        format,
        route,
        durationMs,
        transferBytes,
        decodedBytes,
        cached,
        isSlow,
        recordedAt: now,
      });
      changed = true;
    }
  }

  if (!changed) return false;

  store.images = Array.from(byId.values())
    .sort((a, b) => b.recordedAt - a.recordedAt || b.durationMs - a.durationMs)
    .slice(0, MAX_IMAGES);

  recomputeRouteImageStats(store, route);
  store.lastProbeAt = now;
  schedulePersist();
  return true;
}

function captureNavigationTiming(route: string): void {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') return;
  try {
    const navEntries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    const nav = navEntries[0];
    if (nav) {
      const ttfb = nav.responseStart > 0 ? nav.responseStart - (nav.requestStart || 0) : 0;
      const fallbackTtfb = nav.responseStart > 0 ? nav.responseStart : ttfb;
      const finalTtfb = ttfb > 0 ? ttfb : fallbackTtfb;
      if (finalTtfb > 0) {
        updateVital('ttfb', finalTtfb, route);
      }
    }
  } catch {
    // ignore unsupported navigation timing
  }
}

function supportsEntryType(type: string): boolean {
  if (typeof PerformanceObserver === 'undefined') return false;
  const types = (PerformanceObserver as unknown as { supportedEntryTypes?: readonly string[] }).supportedEntryTypes;
  return Array.isArray(types) ? types.includes(type) : true;
}

export function scanCurrentPageImages(route?: string): ImageTimingRecord[] {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') {
    return getStore().images;
  }
  const active = route || currentRoute || window.location.pathname || '/';
  try {
    const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    ingestImageEntries(resources, active);
  } catch {
    // ignore
  }
  return getStore().images;
}

export function recordRouteVisit(pathname: string): void {
  currentRoute = pathname || '/';
  const store = getStore();
  store.activeRoute = currentRoute;
  ensureRouteSnapshot(store, currentRoute);
  store.lastProbeAt = Date.now();
  // Defer image scan briefly so route images start/finish entering ResourceTiming
  if (typeof window !== 'undefined') {
    window.setTimeout(() => scanCurrentPageImages(currentRoute), 900);
    window.setTimeout(() => scanCurrentPageImages(currentRoute), 2600);
  }
  schedulePersist();
}

export function runLiveProbe(): PerfMonitorStore {
  if (typeof window === 'undefined') return getStore();
  const route = window.location.pathname || currentRoute || '/';
  currentRoute = route;
  captureNavigationTiming(route);
  scanCurrentPageImages(route);
  const store = getStore();
  store.activeRoute = route;
  store.lastProbeAt = Date.now();
  schedulePersist();
  return store;
}

export function clearPerfHistory(): PerfMonitorStore {
  memoryStore = emptyStore();
  clsSessionValue = 0;
  clsSessionEntries = [];
  clsLastEntryTime = -Infinity;
  clsFirstEntryTime = -Infinity;
  clsMaxSession = 0;
  maxInpDuration = 0;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    memoryStore.activeRoute = window.location.pathname || '/';
  }
  dispatchUpdate();
  return memoryStore;
}

export function startWebVitalsCollection(): void {
  if (collectorStarted || typeof window === 'undefined') return;
  collectorStarted = true;
  currentRoute = window.location.pathname || '/';
  const store = getStore();
  store.activeRoute = currentRoute;

  captureNavigationTiming(currentRoute);
  scanCurrentPageImages(currentRoute);

  if (typeof PerformanceObserver === 'undefined') return;

  // Largest Contentful Paint (LCP)
  if (supportsEntryType('largest-contentful-paint')) {
    try {
      const lcpObserver = new PerformanceObserver((list) => {
        const entries = list.getEntries();
        const last = entries[entries.length - 1];
        if (last) {
          updateVital('lcp', last.startTime, currentRoute, describeLcpElement(last));
        }
      });
      lcpObserver.observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {
      // ignore unsupported observer options
    }
  }

  // First Input Delay (FID)
  if (supportsEntryType('first-input')) {
    try {
      const fidObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as Array<PerformanceEntry & { processingStart?: number }>) {
          if (typeof entry.processingStart === 'number') {
            const delay = Math.max(0, entry.processingStart - entry.startTime);
            const store = getStore();
            const now = Date.now();
            store.latestFidMs = delay;
            recordWeeklyMetric(store, 'fid', delay, now);
            store.lastProbeAt = now;
            schedulePersist();
          }
        }
      });
      fidObserver.observe({ type: 'first-input', buffered: true });
    } catch {
      // ignore unsupported observer options
    }
  }

  // First Contentful Paint (FCP)
  if (supportsEntryType('paint')) {
    try {
      const paintObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.name === 'first-contentful-paint') {
            updateVital('fcp', entry.startTime, currentRoute);
          }
        }
      });
      paintObserver.observe({ type: 'paint', buffered: true });
    } catch {
      // ignore
    }
  }

  // Cumulative Layout Shift (CLS) using session windows
  if (supportsEntryType('layout-shift')) {
    try {
      const clsObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as Array<PerformanceEntry & { value?: number; hadRecentInput?: boolean }>) {
          if (entry.hadRecentInput) continue;
          const val = entry.value ?? 0;
          if (val <= 0) continue;
          const startTime = entry.startTime;
          if (
            clsSessionEntries.length > 0 &&
            startTime - clsLastEntryTime < 1000 &&
            startTime - clsFirstEntryTime < 5000
          ) {
            clsSessionValue += val;
            clsSessionEntries.push(val);
          } else {
            clsSessionValue = val;
            clsSessionEntries = [val];
            clsFirstEntryTime = startTime;
          }
          clsLastEntryTime = startTime;
          if (clsSessionValue >= clsMaxSession) {
            clsMaxSession = clsSessionValue;
            updateVital('cls', clsMaxSession, currentRoute);
          }
        }
      });
      clsObserver.observe({ type: 'layout-shift', buffered: true });
    } catch {
      // ignore
    }
  }

  // Interaction to Next Paint (INP approximation via event timing)
  if (supportsEntryType('event')) {
    try {
      const inpObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as Array<PerformanceEntry & { interactionId?: number }>) {
          if (!entry.interactionId && entry.duration < 40) continue;
          if (entry.duration > maxInpDuration) {
            maxInpDuration = entry.duration;
            updateVital('inp', maxInpDuration, currentRoute);
          }
        }
      });
      inpObserver.observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
    } catch {
      // ignore
    }
  }

  // Resource timing observer for real-time image load speeds
  if (supportsEntryType('resource')) {
    try {
      const resourceObserver = new PerformanceObserver((list) => {
        const resources = list.getEntries() as PerformanceResourceTiming[];
        ingestImageEntries(resources, currentRoute);
      });
      resourceObserver.observe({ type: 'resource', buffered: true });
    } catch {
      // ignore
    }
  }

  // Periodically refresh images on load completion
  if (document.readyState === 'complete') {
    window.setTimeout(() => scanCurrentPageImages(currentRoute), 400);
  } else {
    window.addEventListener(
      'load',
      () => {
        captureNavigationTiming(currentRoute);
        window.setTimeout(() => scanCurrentPageImages(currentRoute), 350);
      },
      { once: true }
    );
  }
}

export function getPerfSnapshot(): PerfMonitorStore {
  return loadPerfStore();
}
