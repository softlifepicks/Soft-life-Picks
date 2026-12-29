import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Pause,
  RefreshCw,
  Search,
  ShieldAlert,
  Wand2,
  XCircle,
} from 'lucide-react';
import {
  exportLinkHealthCsv,
  type LinkHealthResult,
  type LinkHealthStatus,
} from '../../lib/affiliateHealth';
import type { UrlFixProposal } from '../../lib/affiliateUrlFixer';
import type { AffiliateLink, Article, Product } from '../../types/cms';

export interface AffiliateHealthRowItem {
  key: string;
  source: 'tracked' | 'product' | 'article';
  label: string;
  network: string;
  destinationUrl: string;
  active: boolean;
  link?: AffiliateLink;
  product?: Product;
  article?: Article;
}

interface AffiliateHealthPanelProps {
  items: AffiliateHealthRowItem[];
  resultsById: Record<string, LinkHealthResult>;
  fixProposalsById: Record<string, UrlFixProposal>;
  lastScanAt: string | null;
  autoCheckEnabled: boolean;
  scanning: boolean;
  scanningIds: Set<string>;
  fixing: boolean;
  fixingIds: Set<string>;
  progress: { done: number; total: number } | null;
  onToggleAutoCheck: (enabled: boolean) => void;
  onRunScan: (targetItems?: AffiliateHealthRowItem[]) => Promise<void>;
  onAutoFixOne: (item: AffiliateHealthRowItem, proposal: UrlFixProposal) => Promise<void>;
  onAutoFixAll: (targets: Array<{ item: AffiliateHealthRowItem; proposal: UrlFixProposal }>) => Promise<void>;
  onEditLink: (link: AffiliateLink) => void;
  onPauseLink: (link: AffiliateLink) => Promise<void>;
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Never scanned';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return 'Never scanned';
  const diffMin = Math.floor((Date.now() - ts) / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

function renderStatusBadge(status: LinkHealthStatus | 'unchecked', isChecking: boolean) {
  if (isChecking) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FAF7F4] border border-[#EAE1D8] text-[#6B645E] text-[11px] font-medium whitespace-nowrap">
        <RefreshCw className="w-3 h-3 animate-spin" />
        <span>Checking…</span>
      </span>
    );
  }
  if (status === 'healthy') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F4F8F4] border border-[#D4E4D4] text-[#2D5F36] text-[11px] font-medium whitespace-nowrap">
        <CheckCircle2 className="w-3 h-3" />
        <span>Healthy</span>
      </span>
    );
  }
  if (status === 'warning') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FFFBF2] border border-[#EAD7B1] text-[#6B4F1D] text-[11px] font-medium whitespace-nowrap">
        <AlertTriangle className="w-3 h-3" />
        <span>Warning</span>
      </span>
    );
  }
  if (status === 'broken') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FDF2F2] border border-[#F1D5D5] text-[#9E3535] text-[11px] font-medium whitespace-nowrap">
        <XCircle className="w-3 h-3" />
        <span>Broken</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FAF7F4] border border-[#EAE1D8] text-[#7B736C] text-[11px] font-medium whitespace-nowrap">
      <Clock className="w-3 h-3" />
      <span>Unchecked</span>
    </span>
  );
}

export function AffiliateHealthPanel({
  items,
  resultsById,
  fixProposalsById,
  lastScanAt,
  autoCheckEnabled,
  scanning,
  scanningIds,
  fixing,
  fixingIds,
  progress,
  onToggleAutoCheck,
  onRunScan,
  onAutoFixOne,
  onAutoFixAll,
  onEditLink,
  onPauseLink,
}: AffiliateHealthPanelProps) {
  const [filter, setFilter] = useState<'all' | 'broken' | 'warning' | 'healthy' | 'unchecked'>('all');
  const [query, setQuery] = useState('');
  const [copiedReport, setCopiedReport] = useState(false);

  const fixTargets = useMemo(
    () =>
      items
        .map((item) => {
          const proposal = fixProposalsById[item.key];
          return proposal ? { item, proposal } : null;
        })
        .filter((x): x is { item: AffiliateHealthRowItem; proposal: UrlFixProposal } => Boolean(x)),
    [items, fixProposalsById]
  );

  const counts = useMemo(() => {
    let healthy = 0;
    let warning = 0;
    let broken = 0;
    let unchecked = 0;

    items.forEach((item) => {
      const res = resultsById[item.key];
      if (!res || res.url !== item.destinationUrl.trim()) {
        unchecked += 1;
      } else if (res.status === 'healthy') {
        healthy += 1;
      } else if (res.status === 'warning') {
        warning += 1;
      } else {
        broken += 1;
      }
    });

    return { healthy, warning, broken, unchecked };
  }, [items, resultsById]);

  const issueItems = useMemo(
    () =>
      items.filter((item) => {
        const res = resultsById[item.key];
        return res && res.url === item.destinationUrl.trim() && (res.status === 'broken' || res.status === 'warning');
      }),
    [items, resultsById]
  );

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .map((item) => {
        const res = resultsById[item.key];
        const validResult = res && res.url === item.destinationUrl.trim() ? res : undefined;
        const effectiveStatus: LinkHealthStatus | 'unchecked' = validResult?.status || 'unchecked';
        return { item, health: validResult, effectiveStatus };
      })
      .filter(({ item, effectiveStatus }) => {
        if (filter !== 'all' && effectiveStatus !== filter) return false;
        if (!q) return true;
        return (
          item.label.toLowerCase().includes(q) ||
          item.destinationUrl.toLowerCase().includes(q) ||
          item.network.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const rank = (s: LinkHealthStatus | 'unchecked') =>
          s === 'broken' ? 0 : s === 'warning' ? 1 : s === 'unchecked' ? 2 : 3;
        return rank(a.effectiveStatus) - rank(b.effectiveStatus) || a.item.label.localeCompare(b.item.label);
      });
  }, [items, resultsById, filter, query]);

  const handleExport = () => {
    exportLinkHealthCsv(
      filteredRows.map(({ item, health }) => ({
        label: item.label,
        network: item.network,
        url: item.destinationUrl,
        health,
      }))
    );
  };

  const handleCopyIssuesReport = async () => {
    if (issueItems.length === 0) return;
    const lines = [
      `SoftLifePicks Affiliate Link Health Report (${new Date().toLocaleDateString()})`,
      `Issues flagged: ${counts.broken} broken, ${counts.warning} warning`,
      '',
      ...issueItems.map((item) => {
        const res = resultsById[item.key];
        const statusLabel = (res?.status || 'issue').toUpperCase();
        const code = res?.statusCode ?? 'ERR';
        const reason = res?.reason || 'Check URL';
        const sourceLabel =
          item.source === 'article' ? 'Article' : item.source === 'product' ? 'Product' : 'Tracked';
        return `[${statusLabel} ${code}] (${sourceLabel}) ${item.label}\n  URL: ${item.destinationUrl}\n  Reason: ${reason}`;
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2400);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => setFilter((prev) => (prev === 'healthy' ? 'all' : 'healthy'))}
          className={`text-left bg-white border rounded-2xl p-4 transition-colors cursor-pointer ${
            filter === 'healthy'
              ? 'border-[#2D5F36] ring-1 ring-[#2D5F36]/20'
              : 'border-[#E5DBD1] hover:border-[#2D5F36]/50'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>Healthy Links</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-[#2D5F36]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-2 tabular-nums">
            {counts.healthy}
          </p>
          <p className="text-[11px] text-[#7B736C] mt-1">Returning HTTP 2xx cleanly</p>
        </button>

        <button
          type="button"
          onClick={() => setFilter((prev) => (prev === 'warning' ? 'all' : 'warning'))}
          className={`text-left bg-white border rounded-2xl p-4 transition-colors cursor-pointer ${
            filter === 'warning'
              ? 'border-[#C9A35B] ring-1 ring-[#C9A35B]/25'
              : 'border-[#E5DBD1] hover:border-[#C9A35B]/60'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>Warnings</span>
            <AlertTriangle className="w-3.5 h-3.5 text-[#6B4F1D]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#6B4F1D] mt-2 tabular-nums">
            {counts.warning}
          </p>
          <p className="text-[11px] text-[#7B736C] mt-1">Bot check, redirect, or missing tag</p>
        </button>

        <button
          type="button"
          onClick={() => setFilter((prev) => (prev === 'broken' ? 'all' : 'broken'))}
          className={`text-left bg-white border rounded-2xl p-4 transition-colors cursor-pointer ${
            filter === 'broken'
              ? 'border-[#9E3535] ring-1 ring-[#9E3535]/20'
              : 'border-[#E5DBD1] hover:border-[#9E3535]/50'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>Broken / Dead</span>
            <ShieldAlert className="w-3.5 h-3.5 text-[#9E3535]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#9E3535] mt-2 tabular-nums">
            {counts.broken}
          </p>
          <p className="text-[11px] text-[#7B736C] mt-1">404, 410, timeout, or DNS errors</p>
        </button>

        <div className="bg-white border border-[#E5DBD1] rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>Last Scan</span>
            <Clock className="w-3.5 h-3.5 text-[#8C715B]" />
          </div>
          <p className="font-serif text-xl font-semibold text-[#34312F] mt-2">
            {scanning && progress
              ? `${progress.done} / ${progress.total}`
              : formatRelativeTime(lastScanAt)}
          </p>
          <label className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-[#6B645E] cursor-pointer">
            <input
              type="checkbox"
              checked={autoCheckEnabled}
              onChange={(e) => onToggleAutoCheck(e.target.checked)}
              className="accent-[#A56572]"
            />
            <span>Auto-check every 6h on open</span>
          </label>
        </div>
      </div>

      {/* Controls */}
      <div className="bg-white border border-[#E5DBD1] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Destination URL Health Check
            </h2>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Verifies live HTTP status, redirect chains, timeouts, and missing Amazon affiliate tags via server-side checks.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {issueItems.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => void handleCopyIssuesReport()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#A56572] cursor-pointer"
                >
                  {copiedReport ? (
                    <Check className="w-3.5 h-3.5 text-[#2D5F36]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedReport ? 'Copied Report' : 'Copy Issues Report'}</span>
                </button>
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => void onRunScan(issueItems)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#A56572] disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                  <span>Re-check Issues ({issueItems.length})</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleExport}
              disabled={filteredRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#8C715B] disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              disabled={scanning || items.length === 0}
              onClick={() => void onRunScan(items)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
              <span>
                {scanning && progress
                  ? `Checking ${progress.done}/${progress.total}…`
                  : `Check All Links (${items.length})`}
              </span>
            </button>
          </div>
        </div>

        {/* One-Click Auto-Fix Callout */}
        {fixTargets.length > 0 && (
          <div className="p-3.5 rounded-xl bg-[#FFFBF2] border border-[#EAD7B1] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-[#6B4F1D]">
              <Wand2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  {fixTargets.length} {fixTargets.length === 1 ? 'URL anomaly can' : 'URL anomalies can'} be auto-fixed
                </p>
                <p className="text-[11px] opacity-90 mt-0.5">
                  Updates canonical redirect trailing slashes and cleans malformed URLs without touching affiliate tracking tags.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={fixing || scanning}
              onClick={() => void onAutoFixAll(fixTargets)}
              className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium disabled:opacity-60 cursor-pointer"
            >
              <Wand2 className={`w-3.5 h-3.5 ${fixing ? 'animate-pulse' : ''}`} />
              <span>{fixing ? 'Auto-Fixing…' : `Auto-Fix All (${fixTargets.length})`}</span>
            </button>
          </div>
        )}

        {/* Progress Bar */}
        {scanning && progress && progress.total > 0 && (
          <div className="h-1.5 w-full rounded-full bg-[#EFE8E1] overflow-hidden">
            <div
              className="h-full bg-[#A56572] transition-all duration-200 rounded-full"
              style={{ width: `${Math.min(100, Math.round((progress.done / progress.total) * 100))}%` }}
            />
          </div>
        )}

        {/* Search & Filter Pills */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#8C715B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search links or networks..."
              className="w-full pl-9 pr-3 py-2 bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                { id: 'all', label: `All (${items.length})` },
                { id: 'broken', label: `Broken (${counts.broken})` },
                { id: 'warning', label: `Warnings (${counts.warning})` },
                { id: 'healthy', label: `Healthy (${counts.healthy})` },
                { id: 'unchecked', label: `Unchecked (${counts.unchecked})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`px-3 py-1.5 rounded-full border font-medium cursor-pointer transition-colors ${
                  filter === opt.id
                    ? 'bg-[#34312F] text-white border-[#34312F]'
                    : 'bg-[#FAF7F4] text-[#5E5751] border-[#E5DBD1] hover:border-[#C9A98F]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left min-w-[720px]">
            <thead>
              <tr className="border-b border-[#EFE8E1] text-[11px] uppercase tracking-wider text-[#7B736C]">
                <th className="py-2.5 pr-4">Link / Destination</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 pr-4">HTTP / Speed</th>
                <th className="py-2.5 pr-4">Diagnostics</th>
                <th className="py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3ECE6]">
              {filteredRows.map(({ item, health, effectiveStatus }) => {
                const isChecking = scanningIds.has(item.key);
                const isFixingRow = fixingIds.has(item.key);
                const proposal = fixProposalsById[item.key];
                return (
                  <tr key={item.key} className="hover:bg-[#FAF7F4]/70">
                    <td className="py-3 pr-4 max-w-[270px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-[#34312F]">{item.label}</span>
                        <span className="px-2 py-0.5 rounded-full bg-[#FAF7F4] border border-[#EAE1D8] text-[#6B645E] text-[10px] font-medium">
                          {item.network}
                        </span>
                        {item.source === 'article' && (
                          <span className="px-2 py-0.5 rounded-full bg-[#F8F1F2] border border-[#E6CFD4] text-[#7D4652] text-[10px] font-medium">
                            Article
                          </span>
                        )}
                        {item.source === 'product' && (
                          <span className="px-2 py-0.5 rounded-full bg-[#FAF7F4] border border-[#DFD5CA] text-[#6B645E] text-[10px] font-medium">
                            Product
                          </span>
                        )}
                        {item.source === 'tracked' && !item.active && (
                          <span className="px-2 py-0.5 rounded-full bg-[#EFE8E1] text-[#6B645E] text-[10px] font-medium">
                            Paused
                          </span>
                        )}
                      </div>
                      {/^https?:\/\//i.test((item.destinationUrl || '').trim()) ? (
                        <a
                          href={item.destinationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-[#8C715B] hover:underline truncate max-w-[250px] mt-0.5"
                        >
                          <span className="truncate">{item.destinationUrl}</span>
                          <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                        </a>
                      ) : (
                        <p className="text-[11px] text-[#9E3535] truncate max-w-[250px] mt-0.5">
                          {item.destinationUrl || 'Empty URL'}
                        </p>
                      )}
                    </td>
                    <td className="py-3 pr-4">{renderStatusBadge(effectiveStatus, isChecking)}</td>
                    <td className="py-3 pr-4 tabular-nums text-[#5E5751]">
                      {health ? (
                        <div>
                          <span className="font-medium text-[#34312F]">
                            {health.statusCode ?? 'ERR'}
                          </span>
                          <span className="text-[#7B736C]"> · {health.latencyMs}ms</span>
                          {health.redirectCount > 0 && (
                            <p className="text-[10px] text-[#7B736C]">
                              {health.redirectCount} {health.redirectCount === 1 ? 'redirect' : 'redirects'}
                            </p>
                          )}
                        </div>
                      ) : (
                        <span className="text-[#7B736C]">—</span>
                      )}
                    </td>
                    <td className="py-3 pr-4 max-w-[240px]">
                      {health ? (
                        <div className="space-y-0.5">
                          <p
                            className={`text-[11px] ${
                              health.status === 'broken'
                                ? 'text-[#9E3535]'
                                : health.status === 'warning'
                                  ? 'text-[#6B4F1D]'
                                  : 'text-[#5E5751]'
                            }`}
                          >
                            {health.reason}
                          </p>
                          {health.warnings.length > 1 && (
                            <p className="text-[10px] text-[#7B736C]">
                              +{health.warnings.slice(1).join(' · ')}
                            </p>
                          )}
                          {health.finalUrl && health.finalUrl !== item.destinationUrl && (
                            <p className="text-[10px] text-[#7B736C] truncate" title={health.finalUrl}>
                              → {health.finalUrl}
                            </p>
                          )}
                          {proposal && (
                            <p
                              className="text-[10px] font-medium text-[#6B4F1D] truncate"
                              title={`Suggested: ${proposal.fixedUrl}`}
                            >
                              Auto-fix: {proposal.reasons.join(', ')}
                            </p>
                          )}
                        </div>
                      ) : proposal ? (
                        <p
                          className="text-[10px] font-medium text-[#6B4F1D] truncate"
                          title={`Suggested: ${proposal.fixedUrl}`}
                        >
                          Auto-fix: {proposal.reasons.join(', ')}
                        </p>
                      ) : (
                        <span className="text-[11px] text-[#7B736C]">Run a check to inspect URL health</span>
                      )}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap space-x-2.5">
                      {proposal && (
                        <button
                          type="button"
                          disabled={fixing || isFixingRow || scanning}
                          onClick={() => void onAutoFixOne(item, proposal)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6B4F1D] hover:underline disabled:opacity-50 cursor-pointer"
                          title={`Update URL to: ${proposal.fixedUrl}`}
                        >
                          <Wand2 className="w-3 h-3" />
                          <span>{isFixingRow ? 'Fixing…' : 'Auto-Fix'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={scanning || isChecking}
                        onClick={() => void onRunScan([item])}
                        className="text-[11px] font-medium text-[#8C715B] hover:text-[#34312F] hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        Re-check
                      </button>
                      {item.source === 'tracked' && item.link && (
                        <>
                          <button
                            type="button"
                            onClick={() => onEditLink(item.link!)}
                            className="text-[11px] font-medium text-[#34312F] hover:underline cursor-pointer"
                          >
                            Edit
                          </button>
                          {item.active && effectiveStatus === 'broken' && (
                            <button
                              type="button"
                              onClick={() => void onPauseLink(item.link!)}
                              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#9E3535] hover:underline cursor-pointer"
                            >
                              <Pause className="w-3 h-3" />
                              <span>Pause</span>
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[#7B736C]">
                    {items.length === 0
                      ? 'No affiliate links to check yet.'
                      : 'No affiliate links match the selected health filter.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
