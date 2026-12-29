export interface AffiliateAuditExportRow {
  articleTitle: string;
  articleSlug: string;
  articleStatus: string;
  category: string;
  network: string;
  destinationUrl: string;
  commissionStatus: 'ready' | 'missing-tag' | 'no-link' | 'invalid-url';
  commissionDetail: string;
  healthStatus: 'healthy' | 'warning' | 'broken' | 'unchecked';
  statusCode: number | null;
  latencyMs: number | null;
  redirectCount: number | null;
  finalUrl: string;
  newlyBroken: boolean;
  reason: string;
  suggestedFixLabel: string;
  suggestedFixUrl: string;
  checkedAt: string;
}

export interface AffiliateAuditExportSummary {
  scopeLabel: string;
  totalReviews: number;
  commissionReady: number;
  readinessPct: number;
  healthy: number;
  warning: number;
  broken: number;
  unchecked: number;
  commissionGaps: number;
  noLink: number;
  lastScanAt: string | null;
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  // Mitigate spreadsheet formula injection when exporting untrusted URLs/titles
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function getFileStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

export function exportAffiliateAuditCsv(
  rows: AffiliateAuditExportRow[],
  scopeSlug = 'all'
): string {
  const header = [
    'Review Title',
    'Review Slug',
    'Article Status',
    'Category',
    'Affiliate Network',
    'Destination URL',
    'Commission Readiness',
    'Commission Detail',
    'HTTP Health Status',
    'HTTP Code',
    'Latency (ms)',
    'Redirects',
    'Final URL',
    'Newly Broken',
    'Diagnostic Reason',
    'Suggested Fix',
    'Suggested Redirect URL',
    'Last Checked At',
  ].join(',');

  const body = rows.map((row) =>
    [
      row.articleTitle,
      row.articleSlug,
      row.articleStatus,
      row.category,
      row.network,
      row.destinationUrl,
      row.commissionStatus,
      row.commissionDetail,
      row.healthStatus,
      row.statusCode ?? '',
      row.latencyMs ?? '',
      row.redirectCount ?? '',
      row.finalUrl,
      row.newlyBroken ? 'Yes' : 'No',
      row.reason,
      row.suggestedFixLabel,
      row.suggestedFixUrl,
      row.checkedAt,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const filename = `softlifepicks-affiliate-audit-${scopeSlug}-${getFileStamp()}.csv`;
  triggerDownload([header, ...body].join('\n'), filename, 'text/csv;charset=utf-8;');
  return filename;
}

export function exportAffiliateAuditJson(
  rows: AffiliateAuditExportRow[],
  summary: AffiliateAuditExportSummary,
  scopeSlug = 'all'
): string {
  const payload = {
    brand: 'SoftLifePicks',
    reportType: 'affiliate-link-health-audit',
    generatedAt: new Date().toISOString(),
    summary,
    reviews: rows,
  };

  const filename = `softlifepicks-affiliate-audit-${scopeSlug}-${getFileStamp()}.json`;
  triggerDownload(JSON.stringify(payload, null, 2), filename, 'application/json;charset=utf-8;');
  return filename;
}
