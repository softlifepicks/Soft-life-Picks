import { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
  Wand2,
  Zap,
} from 'lucide-react';
import {
  exportHeadScanCsv,
  type HeadScanResult,
  type HeadScanStatusClass,
  type LinkHealthResult,
} from '../../lib/affiliateHealth';
import type { UrlFixProposal } from '../../lib/affiliateUrlFixer';
import type { AffiliateHealthRowItem } from './AffiliateHealthPanel';

interface QuickHeadScanPanelProps {
  items: AffiliateHealthRowItem[];
  resultsById: Record<string, HeadScanResult>;
  getHealthById: Record<string, LinkHealthResult>;
  fixProposalsById: Record<string, UrlFixProposal>;
  scanning: boolean;
  scanningIds: Set<string>;
  getCheckingIds: Set<string>;
  fixing: boolean;
  fixingIds: Set<string>;
  progress: { done: number; total: number } | null;
  elapsedMs: number | null;
  onRunHeadScan: (targetItems?: AffiliateHealthRowItem[]) => Promise<void>;
  onVerifyViaGet: (item: AffiliateHealthRowItem) => Promise<void>;
  onAutoFixOne: (item: AffiliateHealthRowItem, proposal: UrlFixProposal) => Promise<void>;
  onAutoFixAll: (targets: Array<{ item: AffiliateHealthRowItem; proposal: UrlFixProposal }>) => Promise<void>;
}

function isSafeHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test((url || '').trim());
}

function renderStatusCodeBadge(head: HeadScanResult | undefined, isScanning: boolean) {
  if (isScanning) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FAF7F4] border border-[#EAE1D8] text-[#6B645E] text-[11px] font-medium whitespace-nowrap">
        <RefreshCw className="w-3 h-3 animate-spin" />
        <span>HEAD…</span>
      </span>
    );
  }
  if (!head) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FAF7F4] border border-[#EAE1D8] text-[#7B736C] text-[11px] font-medium whitespace-nowrap">
        <span>—</span>
      </span>
    );
  }
  if (head.statusClass === '2xx') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F4F8F4] border border-[#D4E4D4] text-[#2D5F36] text-[11px] font-semibold tabular-nums whitespace-nowrap">
        <span>HEAD {head.statusCode}</span>
      </span>
    );
  }
  if (head.statusClass === '3xx') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FAF7F4] border border-[#DFD5CA] text-[#5E5751] text-[11px] font-semibold tabular-nums whitespace-nowrap">
        <span>HEAD {head.statusCode}</span>
      </span>
    );
  }
  if (head.statusClass === '4xx' || head.statusClass === '5xx') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FFFBF2] border border-[#EAD7B1] text-[#6B4F1D] text-[11px] font-semibold tabular-nums whitespace-nowrap">
        <span>HEAD {head.statusCode}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FDF2F2] border border-[#F1D5D5] text-[#9E3535] text-[11px] font-semibold whitespace-nowrap">
      <span>ERR</span>
    </span>
  );
}

export function QuickHeadScanPanel({
  items,
  resultsById,
  getHealthById,
  fixProposalsById,
  scanning,
  scanningIds,
  getCheckingIds,
  fixing,
  fixingIds,
  progress,
  elapsedMs,
  onRunHeadScan,
  onVerifyViaGet,
  onAutoFixOne,
  onAutoFixAll,
}: QuickHeadScanPanelProps) {
  const [filter, setFilter] = useState<'all' | HeadScanStatusClass | 'unscanned'>('all');
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);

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

  const summary = useMemo(() => {
    let ok2xx = 0;
    let redirect3xx = 0;
    let client4xx = 0;
    let server5xx = 0;
    let errors = 0;
    let unscanned = 0;
    let latencySum = 0;
    let latencyCount = 0;

    items.forEach((item) => {
      const res = resultsById[item.key];
      if (!res || res.url !== item.destinationUrl.trim()) {
        unscanned += 1;
        return;
      }
      latencySum += res.latencyMs;
      latencyCount += 1;
      if (res.statusClass === '2xx') ok2xx += 1;
      else if (res.statusClass === '3xx') redirect3xx += 1;
      else if (res.statusClass === '4xx') client4xx += 1;
      else if (res.statusClass === '5xx') server5xx += 1;
      else errors += 1;
    });

    return {
      ok2xx,
      redirect3xx,
      client4xx,
      server5xx,
      errors,
      unscanned,
      scanned: latencyCount,
      avgLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0,
    };
  }, [items, resultsById]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .map((item) => {
        const res = resultsById[item.key];
        const head = res && res.url === item.destinationUrl.trim() ? res : undefined;
        const getRes = getHealthById[item.key];
        const getHealth = getRes && getRes.url === item.destinationUrl.trim() ? getRes : undefined;
        const effectiveClass: HeadScanStatusClass | 'unscanned' = head?.statusClass || 'unscanned';
        return { item, head, getHealth, effectiveClass };
      })
      .filter(({ item, effectiveClass }) => {
        if (filter !== 'all' && effectiveClass !== filter) return false;
        if (!q) return true;
        return (
          item.label.toLowerCase().includes(q) ||
          item.destinationUrl.toLowerCase().includes(q) ||
          item.network.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const rank = (c: HeadScanStatusClass | 'unscanned') =>
          c === 'error'
            ? 0
            : c === '5xx'
              ? 1
              : c === '4xx'
                ? 2
                : c === '3xx'
                  ? 3
                  : c === '2xx'
                    ? 4
                    : 5;
        return rank(a.effectiveClass) - rank(b.effectiveClass) || a.item.label.localeCompare(b.item.label);
      });
  }, [items, resultsById, getHealthById, filter, query]);

  const handleCopyReport = async () => {
    const lines = [
      `Quick HEAD Scan Diagnostic (${new Date().toISOString()})`,
      `Scanned: ${summary.scanned}/${items.length} | 2xx: ${summary.ok2xx} | 3xx: ${summary.redirect3xx} | 4xx: ${summary.client4xx} | 5xx: ${summary.server5xx} | Errors: ${summary.errors} | Avg: ${summary.avgLatencyMs}ms`,
      '',
      ...rows.map(({ item, head }) => {
        const code = head?.statusCode ?? (head ? 'ERR' : 'UNSCANNED');
        const lat = head ? `${head.latencyMs}ms` : '—';
        const note = head?.error || head?.note || '';
        return `[${code}] (${lat}) ${item.label} — ${item.destinationUrl}${note ? ` | ${note}` : ''}`;
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in restricted contexts
    }
  };

  const handleExport = () => {
    exportHeadScanCsv(
      rows.map(({ item, head }) => ({
        label: item.label,
        network: item.network,
        url: item.destinationUrl,
        head,
      }))
    );
  };

  return (
    <div className="space-y-6">
      {/* Status Bucket KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-[#E5DBD1] rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">2xx OK</p>
          <p className="font-serif text-2xl font-semibold text-[#2D5F36] mt-1.5 tabular-nums">
            {summary.ok2xx}
          </p>
        </div>
        <div className="bg-white border border-[#E5DBD1] rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">3xx Redirect</p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1.5 tabular-nums">
            {summary.redirect3xx}
          </p>
        </div>
        <div className="bg-white border border-[#E5DBD1] rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">4xx Response</p>
          <p className="font-serif text-2xl font-semibold text-[#6B4F1D] mt-1.5 tabular-nums">
            {summary.client4xx}
          </p>
        </div>
        <div className="bg-white border border-[#E5DBD1] rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">5xx Server</p>
          <p className="font-serif text-2xl font-semibold text-[#6B4F1D] mt-1.5 tabular-nums">
            {summary.server5xx}
          </p>
        </div>
        <div className="bg-white border border-[#E5DBD1] rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">Errors</p>
          <p className="font-serif text-2xl font-semibold text-[#9E3535] mt-1.5 tabular-nums">
            {summary.errors}
          </p>
        </div>
        <div className="bg-white border border-[#E5DBD1] rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-medium text-[#7B736C]">
            <span>Avg Speed</span>
            <Activity className="w-3.5 h-3.5 text-[#8C715B]" />
          </div>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1.5 tabular-nums">
            {summary.scanned > 0 ? `${summary.avgLatencyMs}ms` : '—'}
          </p>
          {elapsedMs !== null && !scanning && (
            <p className="text-[10px] text-[#7B736C] mt-0.5 tabular-nums">
              Batch took {(elapsedMs / 1000).toFixed(2)}s
            </p>
          )}
        </div>
      </div>

      {/* Diagnostic Table Card */}
      <div className="bg-white border border-[#E5DBD1] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Quick Batch HEAD Status Diagnostic
            </h2>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Fires parallel single-hop HTTP HEAD requests for raw status codes and latency. Note: shorteners like{' '}
              <span className="font-medium text-[#34312F]">link.amazon</span> may reject HEAD with 404—use{' '}
              <span className="font-medium text-[#34312F]">Verify via GET</span> to confirm live destinations.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyReport()}
              disabled={rows.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#8C715B] disabled:opacity-50 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#2D5F36]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Report'}</span>
            </button>
            <button
              type="button"
              onClick={handleExport}
              disabled={rows.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#8C715B] disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              disabled={scanning || items.length === 0}
              onClick={() => void onRunHeadScan(items)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium disabled:opacity-60 cursor-pointer"
            >
              <Zap className={`w-3.5 h-3.5 ${scanning ? 'animate-pulse' : ''}`} />
              <span>
                {scanning && progress
                  ? `Scanning ${progress.done}/${progress.total}…`
                  : `Run Quick HEAD Scan (${items.length})`}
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
                  {fixTargets.length} {fixTargets.length === 1 ? 'URL can' : 'URLs can'} be auto-cleaned
                </p>
                <p className="text-[11px] opacity-90 mt-0.5">
                  Automatically fixes redirect trailing slashes, duplicate slashes, protocol typos, and query string anomalies while preserving tracking tags.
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

        {/* Search & Status Class Filter Pills */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#8C715B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by link, URL, or network..."
              className="w-full pl-9 pr-3 py-2 bg-[#FAF7F4] border border-[#E5DBD1] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                { id: 'all', label: `All (${items.length})` },
                { id: '2xx', label: `2xx (${summary.ok2xx})` },
                { id: '3xx', label: `3xx (${summary.redirect3xx})` },
                { id: '4xx', label: `4xx (${summary.client4xx})` },
                { id: '5xx', label: `5xx (${summary.server5xx})` },
                { id: 'error', label: `Errors (${summary.errors})` },
                { id: 'unscanned', label: `Pending (${summary.unscanned})` },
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
          <table className="w-full text-xs text-left min-w-[740px]">
            <thead>
              <tr className="border-b border-[#EFE8E1] text-[11px] uppercase tracking-wider text-[#7B736C]">
                <th className="py-2.5 pr-4">Link / URL</th>
                <th className="py-2.5 pr-4">HEAD Code</th>
                <th className="py-2.5 pr-4">Latency</th>
                <th className="py-2.5 pr-4">Response Details</th>
                <th className="py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3ECE6]">
              {rows.map(({ item, head, getHealth }) => {
                const isScanningRow = scanningIds.has(item.key);
                const isCheckingGet = getCheckingIds.has(item.key);
                const isFixingRow = fixingIds.has(item.key);
                const proposal = fixProposalsById[item.key];
                const showGetButton =
                  !head || head.statusClass === '4xx' || head.statusClass === '5xx' || head.statusClass === 'error';
                return (
                  <tr key={item.key} className="hover:bg-[#FAF7F4]/70">
                    <td className="py-3 pr-4 max-w-[270px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-[#34312F]">{item.label}</span>
                        <span className="px-2 py-0.5 rounded-full bg-[#FAF7F4] border border-[#EAE1D8] text-[#6B645E] text-[10px] font-medium">
                          {item.network}
                        </span>
                      </div>
                      {isSafeHttpUrl(item.destinationUrl) ? (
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
                    <td className="py-3 pr-4">
                      <div className="flex flex-col items-start gap-1">
                        {renderStatusCodeBadge(head, isScanningRow)}
                        {getHealth && head && head.statusClass !== '2xx' && (
                          <span
                            className={`text-[10px] font-medium ${
                              getHealth.status === 'healthy'
                                ? 'text-[#2D5F36]'
                                : getHealth.status === 'warning'
                                  ? 'text-[#6B4F1D]'
                                  : 'text-[#9E3535]'
                            }`}
                          >
                            GET: {getHealth.statusCode ?? 'ERR'} ({getHealth.status})
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 pr-4 tabular-nums text-[#5E5751]">
                      {head ? (
                        <div>
                          <span className="font-medium text-[#34312F]">{head.latencyMs}ms</span>
                          {head.serverHeader && (
                            <p className="text-[10px] text-[#7B736C] truncate max-w-[110px]" title={head.serverHeader}>
                              {head.serverHeader}
                            </p>
                          )}
                        </div>
                      ) : (
                        <span className="text-[#7B736C]">—</span>
                      )}
                    </td>
                    <td className="py-3 pr-4 max-w-[250px]">
                      {head ? (
                        <div className="space-y-0.5">
                          <p
                            className={`text-[11px] ${
                              head.error
                                ? 'text-[#9E3535]'
                                : head.statusClass === '4xx' || head.statusClass === '5xx'
                                  ? 'text-[#6B4F1D]'
                                  : 'text-[#5E5751]'
                            }`}
                          >
                            {head.error || head.note}
                          </p>
                          {head.location && (
                            <p className="text-[10px] text-[#7B736C] truncate" title={head.location}>
                              Location: {head.location}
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
                        <span className="text-[11px] text-[#7B736C]">Click Run Quick HEAD Scan to probe</span>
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
                        disabled={scanning || isScanningRow}
                        onClick={() => void onRunHeadScan([item])}
                        className="text-[11px] font-medium text-[#8C715B] hover:text-[#34312F] hover:underline disabled:opacity-50 cursor-pointer"
                      >
                        HEAD
                      </button>
                      {showGetButton && (
                        <button
                          type="button"
                          disabled={isCheckingGet}
                          onClick={() => void onVerifyViaGet(item)}
                          className="text-[11px] font-medium text-[#34312F] hover:underline disabled:opacity-50 cursor-pointer"
                        >
                          {isCheckingGet ? 'Checking…' : 'Verify via GET'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[#7B736C]">
                    {items.length === 0
                      ? 'No affiliate links available to scan yet.'
                      : 'No affiliate links match the selected status filter.'}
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
