import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Zap,
} from 'lucide-react';
import { saveMediaItem } from '../../lib/cmsService';
import { uploadImageFile } from '../../lib/mediaUpload';
import {
  convertImageUrlToWebpResult,
  exportImageAuditCsv,
  formatAuditBytes,
  OVERSIZED_IMAGE_BYTES,
  probeImageHeadersOnServer,
  runImageSizeFormatAudit,
  type ImageAuditItem,
  type ImageHeaderProbeResult,
} from '../../lib/imageSizeAudit';
import type { Article, MediaItem, Product } from '../../types/cms';
import { EditorialImage } from '../EditorialImage';
import { WebpBatchConverterCard } from './WebpBatchConverterCard';

interface ImageSizeFormatAuditPanelProps {
  mediaItems: MediaItem[];
  articles: Article[];
  products: Product[];
  onRefresh: () => Promise<void>;
}

type AuditFilter = 'all' | 'jpeg' | 'needs-webp' | 'oversized' | 'optimal';
type SourceFilter = 'all' | 'media' | 'article' | 'product';

export function ImageSizeFormatAuditPanel({
  mediaItems,
  articles,
  products,
  onRefresh,
}: ImageSizeFormatAuditPanelProps) {
  const [headerProbes, setHeaderProbes] = useState<Record<string, ImageHeaderProbeResult>>({});
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<AuditFilter>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const report = useMemo(
    () =>
      runImageSizeFormatAudit({
        mediaItems,
        articles,
        products,
        headerProbes,
      }),
    [mediaItems, articles, products, headerProbes]
  );

  const handleRunLiveScan = async () => {
    setScanning(true);
    setError(null);
    setNotice(null);
    const urls = report.items.map((item) => item.url);
    if (urls.length === 0) {
      setScanning(false);
      setNotice('No images found to inspect.');
      return;
    }

    setProgress({ done: 0, total: urls.length });
    try {
      const probed = await probeImageHeadersOnServer(urls, (done, total) => {
        setProgress({ done, total });
      });
      setHeaderProbes((prev) => ({ ...prev, ...probed }));
      const checkedCount = Object.values(probed).filter((p) => p.status === 'ok').length;
      setNotice(
        `Scanned ${checkedCount} of ${urls.length} image headers for live file size and MIME format.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan image headers.');
    } finally {
      setScanning(false);
      setProgress(null);
    }
  };

  const handleConvertToWebp = async (item: ImageAuditItem) => {
    if (!item.mediaItem) return;
    setConvertingId(item.id);
    setError(null);
    setNotice(null);
    try {
      const { file: webpFile, sourceBytes } = await convertImageUrlToWebpResult(
        item.url,
        item.filename,
        0.84
      );
      const beforeBytes = sourceBytes > 0 ? sourceBytes : item.sizeBytes || 0;
      const uploaded = await uploadImageFile(webpFile, { skipOptimize: true });
      const finalMime = uploaded.mimeType || 'image/webp';
      if (finalMime !== 'image/webp' && !uploaded.url.toLowerCase().includes('.webp')) {
        throw new Error('Uploaded file was not saved as WebP.');
      }
      const afterBytes = uploaded.sizeBytes || webpFile.size;
      await saveMediaItem(
        {
          ...item.mediaItem,
          filename: uploaded.filename || webpFile.name,
          url: uploaded.url,
          mimeType: finalMime,
          sizeBytes: afterBytes,
        },
        false
      );
      await onRefresh();
      const delta = beforeBytes > 0 ? beforeBytes - afterBytes : 0;
      setNotice(
        delta > 0
          ? `Converted "${item.filename}" to WebP (${formatAuditBytes(beforeBytes)} → ${formatAuditBytes(afterBytes)}, saved ${formatAuditBytes(delta)}).`
          : delta < 0
          ? `Converted "${item.filename}" to WebP (${formatAuditBytes(beforeBytes)} → ${formatAuditBytes(afterBytes)}).`
          : `Converted "${item.filename}" to WebP (${formatAuditBytes(afterBytes)}).`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not convert this image automatically. Download and re-upload as WebP.'
      );
    } finally {
      setConvertingId(null);
    }
  };

  const handleCopySuggestedUrl = (item: ImageAuditItem) => {
    if (!item.suggestedWebpUrl) return;
    navigator.clipboard.writeText(item.suggestedWebpUrl);
    setCopiedId(item.id);
    window.setTimeout(() => setCopiedId(null), 1600);
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return report.items.filter((item) => {
      if (sourceFilter !== 'all' && item.source !== sourceFilter) return false;
      if (filter === 'jpeg' && !item.isUncompressedJpeg) return false;
      if (filter === 'needs-webp' && !item.isLegacyFormat) return false;
      if (filter === 'oversized' && !item.isOversized) return false;
      if (filter === 'optimal' && item.severity !== 'optimal') return false;
      if (!q) return true;
      return (
        item.filename.toLowerCase().includes(q) ||
        item.sourceLabel.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        item.format.toLowerCase().includes(q)
      );
    });
  }, [report.items, filter, sourceFilter, search]);

  const progressPct =
    progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <section className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden">
      {/* Header */}
      <div className="px-6 py-5 border-b border-[#EFE8E1] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#F4E8E5] text-[#A56572] flex items-center justify-center shrink-0">
            <Zap className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Image Size &amp; Format Audit
            </h2>
            <p className="text-xs text-[#6B645E] mt-0.5">
              Detects uncompressed JPEGs, legacy PNG/BMP/TIFF files, and oversized images (&gt;
              {Math.round(OVERSIZED_IMAGE_BYTES / 1024)} KB) with WebP conversion suggestions across your Media Library, articles, and products.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={scanning}
            onClick={() => void handleRunLiveScan()}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#34312F] text-white text-xs font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
          >
            {scanning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>{scanning ? 'Scanning Sizes...' : 'Run Live Size Check'}</span>
          </button>
          <button
            type="button"
            onClick={() => exportImageAuditCsv(report)}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#DFD5CA] text-[#5E5751] text-xs font-medium rounded-lg hover:bg-[#FAF7F4] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {scanning && progress && (
        <div className="px-6 py-2.5 bg-[#FAF7F4] border-b border-[#EFE8E1] flex items-center gap-3 text-xs">
          <div className="flex-1 h-1.5 rounded-full bg-[#EAE1D8] overflow-hidden">
            <div
              className="h-full bg-[#A56572] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span className="text-[#5E5751] font-medium tabular-nums">
            {progress.done}/{progress.total}
          </span>
        </div>
      )}

      {(error || notice) && (
        <div className="px-6 pt-4">
          {error && (
            <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
              {error}
            </div>
          )}
          {notice && !error && (
            <div className="p-3 bg-[#F4F8F4] border border-[#CFE1D2] rounded-lg text-xs text-[#2D5F36]">
              {notice}
            </div>
          )}
        </div>
      )}

      {/* Summary KPIs */}
      <div className="p-6 grid grid-cols-2 lg:grid-cols-4 gap-4 border-b border-[#EFE8E1]">
        <div className="bg-[#FAF7F4] border border-[#EFE8E1] rounded-xl p-4">
          <p className="text-[11px] text-[#7B736C]">Images Audited</p>
          <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums mt-1">
            {report.summary.totalImages}
          </p>
          <p className="text-[11px] text-[#8C715B] mt-1 tabular-nums">
            {report.summary.modernFormatCount} already WebP/AVIF/SVG
          </p>
        </div>

        <div className="bg-[#FAF7F4] border border-[#EFE8E1] rounded-xl p-4">
          <p className="text-[11px] text-[#7B736C]">Uncompressed JPEGs</p>
          <p
            className={`font-serif text-3xl font-semibold tabular-nums mt-1 ${
              report.summary.uncompressedJpegCount > 0 ? 'text-[#9E3535]' : 'text-[#2D5F36]'
            }`}
          >
            {report.summary.uncompressedJpegCount}
          </p>
          <p className="text-[11px] text-[#8C715B] mt-1 tabular-nums">
            {report.summary.needsWebpCount} total eligible for WebP
          </p>
        </div>

        <div className="bg-[#FAF7F4] border border-[#EFE8E1] rounded-xl p-4">
          <p className="text-[11px] text-[#7B736C]">Oversized (&gt;250 KB)</p>
          <p
            className={`font-serif text-3xl font-semibold tabular-nums mt-1 ${
              report.summary.oversizedCount > 0 ? 'text-[#6B4F1D]' : 'text-[#2D5F36]'
            }`}
          >
            {report.summary.oversizedCount}
          </p>
          <p className="text-[11px] text-[#8C715B] mt-1 tabular-nums">
            {formatAuditBytes(report.summary.totalMeasuredBytes)} measured total
          </p>
        </div>

        <div className="bg-[#FAF7F4] border border-[#EFE8E1] rounded-xl p-4">
          <p className="text-[11px] text-[#7B736C]">Est. WebP Savings</p>
          <p className="font-serif text-3xl font-semibold text-[#2D5F36] tabular-nums mt-1">
            {report.summary.estimatedTotalSavingsBytes > 0
              ? formatAuditBytes(report.summary.estimatedTotalSavingsBytes)
              : '—'}
          </p>
          <p className="text-[11px] text-[#8C715B] mt-1">
            After converting legacy images
          </p>
        </div>
      </div>

      {/* One-Click WebP Batch Converter */}
      <div className="px-6 pt-5 pb-2 border-b border-[#EFE8E1]">
        <WebpBatchConverterCard
          mediaItems={mediaItems}
          onRefresh={onRefresh}
        />
      </div>

      {/* Filters & Search */}
      <div className="px-6 py-3.5 bg-[#FAF7F4]/60 border-b border-[#EFE8E1] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: `All (${report.summary.totalImages})` },
              { id: 'jpeg', label: `Uncompressed JPEG (${report.summary.uncompressedJpegCount})` },
              { id: 'needs-webp', label: `Suggest WebP (${report.summary.needsWebpCount})` },
              { id: 'oversized', label: `Oversized (${report.summary.oversizedCount})` },
              { id: 'optimal', label: `Optimal (${report.items.filter((i) => i.severity === 'optimal').length})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                filter === f.id
                  ? 'bg-[#34312F] text-white border-[#34312F]'
                  : 'bg-white text-[#5E5751] border-[#DFD5CA] hover:bg-[#FAF7F4]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
            aria-label="Filter image source"
            className="px-2.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F]"
          >
            <option value="all">All sources</option>
            <option value="media">Media Library</option>
            <option value="article">Articles</option>
            <option value="product">Products</option>
          </select>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search image or format..."
              className="pl-8 pr-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] w-48"
            />
          </div>
        </div>
      </div>

      {/* Results Table */}
      {filteredItems.length === 0 ? (
        <div className="px-6 py-10 text-center">
          <ImageIcon className="w-6 h-6 text-[#8C715B] mx-auto mb-2" />
          <p className="text-sm font-medium text-[#34312F]">No images match the selected filter</p>
        </div>
      ) : (
        <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-[#FAF7F4] border-b border-[#EFE8E1] text-[10px] uppercase tracking-wider text-[#7B736C]">
              <tr>
                <th className="px-5 py-2.5 font-medium">Image</th>
                <th className="px-3 py-2.5 font-medium">Format</th>
                <th className="px-3 py-2.5 font-medium text-right">Size</th>
                <th className="px-3 py-2.5 font-medium">WebP Suggestion</th>
                <th className="px-5 py-2.5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3ECE6]">
              {filteredItems.slice(0, 100).map((item) => (
                <tr key={item.id} className="hover:bg-[#FAF7F4]/50">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3 max-w-[260px]">
                      <div className="w-11 h-9 rounded-md overflow-hidden bg-[#FAF7F4] border border-[#EFE8E1] shrink-0">
                        <EditorialImage
                          src={item.url}
                          alt={item.filename}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="font-medium text-[#34312F] truncate" title={item.filename}>
                          {item.filename}
                        </p>
                        <p className="text-[10px] text-[#8C715B] truncate">
                          {item.sourceLabel}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                        item.severity === 'critical'
                          ? 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]'
                          : item.severity === 'warning'
                          ? 'bg-[#FFFBF2] text-[#6B4F1D] border-[#EBDCBA]'
                          : 'bg-[#F4F8F4] text-[#2D5F36] border-[#CFE1D2]'
                      }`}
                    >
                      {item.severity === 'optimal' ? (
                        <CheckCircle2 className="w-2.5 h-2.5" />
                      ) : (
                        <AlertTriangle className="w-2.5 h-2.5" />
                      )}
                      {item.format}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                    <span className="font-medium text-[#34312F]">
                      {formatAuditBytes(item.sizeBytes)}
                    </span>
                    {item.estimatedSavingsBytes && item.estimatedSavingsBytes > 0 ? (
                      <p className="text-[10px] text-[#2D5F36]">
                        → ~{formatAuditBytes(item.estimatedWebpBytes)} (-{item.estimatedSavingsPct}%)
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 max-w-[260px]">
                    <p className="text-[11px] text-[#5E5751] leading-snug">{item.suggestion}</p>
                  </td>
                  <td className="px-5 py-3 text-right whitespace-nowrap">
                    {item.canConvertInBrowser ? (
                      <button
                        type="button"
                        disabled={convertingId === item.id}
                        onClick={() => void handleConvertToWebp(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#A56572] text-white text-[11px] font-medium rounded-lg hover:bg-[#925562] disabled:opacity-60 cursor-pointer"
                      >
                        {convertingId === item.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Sparkles className="w-3 h-3" />
                        )}
                        <span>{convertingId === item.id ? 'Converting...' : 'Convert to WebP'}</span>
                      </button>
                    ) : item.suggestedWebpUrl ? (
                      <button
                        type="button"
                        onClick={() => handleCopySuggestedUrl(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] text-[#34312F] text-[11px] font-medium rounded-lg hover:border-[#A56572] cursor-pointer"
                      >
                        <Copy className="w-3 h-3 text-[#A56572]" />
                        <span>{copiedId === item.id ? 'Copied!' : 'Copy WebP URL'}</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-[#8C715B]">
                        {item.severity === 'optimal' ? 'Ready' : 'Re-upload WebP'}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
