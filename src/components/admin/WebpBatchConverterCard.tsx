import { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Sparkles,
  Square,
  XCircle,
  Zap,
} from 'lucide-react';
import { saveMediaItem } from '../../lib/cmsService';
import {
  convertImageUrlToWebpResult,
  formatAuditBytes,
  runImageSizeFormatAudit,
  type ImageAuditItem,
} from '../../lib/imageSizeAudit';
import { uploadImageFile } from '../../lib/mediaUpload';
import type { MediaItem } from '../../types/cms';
import { EditorialImage } from '../EditorialImage';

interface WebpBatchConverterCardProps {
  mediaItems: MediaItem[];
  onRefresh?: () => Promise<void>;
  compact?: boolean;
}

type BatchRowStatus = 'idle' | 'converting' | 'done' | 'skipped' | 'error';

interface BatchRowResult {
  status: BatchRowStatus;
  filename?: string;
  beforeBytes?: number;
  afterBytes?: number;
  message?: string;
}

function formatFriendlyConverterError(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'Conversion failed';
  if (raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed.error) {
        const where = parsed.path ? ` (${parsed.path})` : '';
        return `${parsed.error}${where}`;
      }
    } catch {
      // Keep raw message if not JSON
    }
  }
  return raw;
}

export function WebpBatchConverterCard({
  mediaItems,
  onRefresh,
  compact = false,
}: WebpBatchConverterCardProps) {
  const [qualityPct, setQualityPct] = useState(84);
  const [maxDim, setMaxDim] = useState(1600);
  const [skipIfLarger, setSkipIfLarger] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string> | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; currentName: string } | null>(null);
  const [results, setResults] = useState<Record<string, BatchRowResult>>({});
  const [summary, setSummary] = useState<{
    converted: number;
    skipped: number;
    failed: number;
    savedBytes: number;
    total: number;
    stopped: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef(false);
  const runningRef = useRef(false);

  const candidates = useMemo(() => {
    const audit = runImageSizeFormatAudit({
      mediaItems,
      articles: [],
      products: [],
      headerProbes: {},
    });
    return audit.items.filter((item) => item.canConvertInBrowser && Boolean(item.mediaItem));
  }, [mediaItems]);

  const effectiveSelectedIds = useMemo(() => {
    if (selectedIds !== null) {
      return new Set(candidates.filter((c) => selectedIds.has(c.id)).map((c) => c.id));
    }
    return new Set(candidates.map((c) => c.id));
  }, [candidates, selectedIds]);

  const toggleId = (id: string) => {
    const next = new Set(effectiveSelectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const toggleAll = () => {
    if (effectiveSelectedIds.size === candidates.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(candidates.map((c) => c.id)));
    }
  };

  const runBatchConversion = async () => {
    if (runningRef.current) return;
    const queue: ImageAuditItem[] = candidates.filter((c) => effectiveSelectedIds.has(c.id));
    if (queue.length === 0) return;

    runningRef.current = true;
    cancelRef.current = false;
    setRunning(true);
    setError(null);
    setSummary(null);
    setResults({});
    setProgress({ done: 0, total: queue.length, currentName: queue[0].filename });

    let converted = 0;
    let skipped = 0;
    let failed = 0;
    let savedBytes = 0;
    const quality = Math.max(0.5, Math.min(0.95, qualityPct / 100));

    for (let i = 0; i < queue.length; i += 1) {
      if (cancelRef.current) break;
      const item = queue[i];
      if (!item.mediaItem) continue;

      setProgress({ done: i, total: queue.length, currentName: item.filename });
      setResults((prev) => ({
        ...prev,
        [item.id]: { status: 'converting', beforeBytes: item.sizeBytes || undefined },
      }));

      try {
        const { file: webpFile, sourceBytes } = await convertImageUrlToWebpResult(
          item.url,
          item.filename,
          quality,
          maxDim
        );
        const beforeBytes = sourceBytes > 0 ? sourceBytes : item.sizeBytes || item.mediaItem.sizeBytes || 0;

        if (skipIfLarger && beforeBytes > 0 && webpFile.size >= beforeBytes) {
          skipped += 1;
          setResults((prev) => ({
            ...prev,
            [item.id]: {
              status: 'skipped',
              beforeBytes,
              afterBytes: webpFile.size,
              message: `Already smaller (${formatAuditBytes(beforeBytes)})`,
            },
          }));
          continue;
        }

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
            mimeType: 'image/webp',
            sizeBytes: afterBytes,
          },
          false
        );

        const delta = beforeBytes > 0 ? beforeBytes - afterBytes : 0;
        if (delta > 0) savedBytes += delta;
        converted += 1;

        const sizeSummary =
          beforeBytes > 0
            ? delta > 0
              ? `${formatAuditBytes(beforeBytes)} → ${formatAuditBytes(afterBytes)} (-${Math.round((delta / beforeBytes) * 100)}%)`
              : delta < 0
              ? `${formatAuditBytes(beforeBytes)} → ${formatAuditBytes(afterBytes)} (+${Math.round((Math.abs(delta) / beforeBytes) * 100)}%)`
              : formatAuditBytes(afterBytes)
            : formatAuditBytes(afterBytes);

        setResults((prev) => ({
          ...prev,
          [item.id]: {
            status: 'done',
            beforeBytes,
            afterBytes,
            message: sizeSummary,
          },
        }));
      } catch (err) {
        failed += 1;
        setResults((prev) => ({
          ...prev,
          [item.id]: {
            status: 'error',
            filename: item.filename,
            message: formatFriendlyConverterError(err),
          },
        }));
      }
    }

    const processed = converted + skipped + failed;
    const stopped = cancelRef.current && processed < queue.length;
    setProgress({ done: processed, total: queue.length, currentName: '' });
    setSummary({ converted, skipped, failed, savedBytes, total: queue.length, stopped });
    runningRef.current = false;
    setRunning(false);
    setSelectedIds(null);
    if (converted > 0 && onRefresh) {
      try {
        await onRefresh();
      } catch (err) {
        setError(
          err instanceof Error
            ? `Converted ${converted} image${converted === 1 ? '' : 's'}, but refreshing the list failed: ${err.message}`
            : 'Converted images, but refresh failed.'
        );
      }
    }
  };

  const progressPct =
    progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className={`bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl overflow-hidden ${compact ? '' : 'mb-5'}`}>
      {/* Top Bar */}
      <div className="px-5 py-4 border-b border-[#EFE8E1] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#F4E8E5] text-[#A56572] flex items-center justify-center shrink-0 mt-0.5">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-serif text-base font-semibold text-[#34312F]">
              One-Click WebP Batch Converter
            </h3>
            <p className="text-xs text-[#6B645E] mt-0.5">
              Converts legacy JPEG, PNG, BMP, and TIFF Media Library images (uploaded files, cloud storage, HTTPS URLs, and starter assets) to WebP and updates their records.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {running ? (
            <button
              type="button"
              onClick={() => {
                cancelRef.current = true;
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#E5C6C6] text-[#9E3535] text-xs font-medium rounded-lg hover:bg-[#FDF2F2] cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>Stop Batch</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={effectiveSelectedIds.size === 0}
              onClick={() => void runBatchConversion()}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#A56572] text-white text-xs font-medium rounded-lg hover:bg-[#925562] disabled:opacity-50 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>
                Convert {effectiveSelectedIds.size > 0 ? `${effectiveSelectedIds.size} ` : ''}to WebP
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Controls */}
      <div className="px-5 py-3 bg-white border-b border-[#EFE8E1] flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-2 text-[#5E5751]">
            <span>Quality</span>
            <input
              type="range"
              min={60}
              max={95}
              step={2}
              value={qualityPct}
              disabled={running}
              onChange={(e) => setQualityPct(Number(e.target.value))}
              className="w-24 accent-[#A56572]"
            />
            <span className="font-semibold text-[#34312F] tabular-nums w-8">{qualityPct}%</span>
          </label>

          <label className="inline-flex items-center gap-2 text-[#5E5751]">
            <span>Max width</span>
            <select
              value={maxDim}
              disabled={running}
              onChange={(e) => setMaxDim(Number(e.target.value))}
              className="px-2 py-1 bg-[#FAF7F4] border border-[#DFD5CA] rounded-md text-xs text-[#34312F]"
            >
              <option value={1200}>1200px</option>
              <option value={1600}>1600px</option>
              <option value={1920}>1920px</option>
            </select>
          </label>

          <label className="inline-flex items-center gap-1.5 text-[#5E5751] cursor-pointer">
            <input
              type="checkbox"
              checked={skipIfLarger}
              disabled={running}
              onChange={(e) => setSkipIfLarger(e.target.checked)}
              className="accent-[#A56572]"
            />
            <span>Skip if WebP is larger</span>
          </label>
        </div>

        {candidates.length > 0 && (
          <button
            type="button"
            disabled={running}
            onClick={toggleAll}
            className="text-[11px] font-medium text-[#A56572] hover:underline disabled:opacity-50 cursor-pointer"
          >
            {effectiveSelectedIds.size === candidates.length ? 'Deselect all' : `Select all (${candidates.length})`}
          </button>
        )}
      </div>

      {/* Progress / Summary */}
      {(running && progress) && (
        <div className="px-5 py-2.5 bg-[#FAF7F4] border-b border-[#EFE8E1] flex items-center gap-3 text-xs">
          <Loader2 className="w-3.5 h-3.5 text-[#A56572] animate-spin shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="flex justify-between text-[11px] text-[#5E5751] mb-1">
              <span className="truncate">Converting {progress.currentName}...</span>
              <span className="tabular-nums font-medium ml-2">
                {progress.done}/{progress.total}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#EAE1D8] overflow-hidden">
              <div
                className="h-full bg-[#A56572] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="mx-5 mt-3 p-2.5 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
          {error}
        </div>
      )}

      {summary && (
        <div
          className={`mx-5 mt-3 p-3 border rounded-lg text-xs flex flex-wrap items-center justify-between gap-2 ${
            summary.converted === 0 && summary.failed > 0
              ? 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]'
              : summary.failed > 0 || summary.stopped
              ? 'bg-[#FFFBF2] border-[#EBDCBA] text-[#6B4F1D]'
              : summary.converted === 0
              ? 'bg-[#FAF7F4] border-[#DFD5CA] text-[#5E5751]'
              : 'bg-[#F4F8F4] border-[#CFE1D2] text-[#2D5F36]'
          }`}
        >
          <span>
            {summary.stopped
              ? `Batch stopped (${summary.converted + summary.skipped + summary.failed} of ${summary.total} processed): `
              : 'Batch complete: '}
            <strong>{summary.converted}</strong> converted to WebP
            {summary.skipped > 0 ? `, ${summary.skipped} skipped` : ''}
            {summary.failed > 0 ? `, ${summary.failed} failed` : ''}.
          </span>
          {summary.savedBytes > 0 && (
            <span className="font-semibold tabular-nums">
              Total saved: {formatAuditBytes(summary.savedBytes)}
            </span>
          )}
        </div>
      )}

      {!running &&
        Object.entries(results).some(([, r]) => r.status === 'error') && (
          <div className="mx-5 mt-2.5 p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold text-[#9E3535]">
                Failure Details
              </p>
              <button
                type="button"
                onClick={() => {
                  const failedIds = Object.entries(results)
                    .filter(([, r]) => r.status === 'error')
                    .map(([id]) => id);
                  setSelectedIds(new Set(failedIds));
                }}
                className="text-[11px] font-medium text-[#9E3535] underline hover:opacity-80 cursor-pointer"
              >
                Select failed only
              </button>
            </div>
            <ul className="space-y-1 max-h-32 overflow-y-auto text-[11px] text-[#7D2B2B]">
              {Object.entries(results)
                .filter(([, r]) => r.status === 'error')
                .map(([id, r]) => (
                  <li key={id} className="break-words">
                    <span className="font-medium">{r.filename || id}:</span>{' '}
                    <span>{r.message || 'Conversion failed'}</span>
                  </li>
                ))}
            </ul>
          </div>
        )}

      {/* Candidate Queue */}
      <div className="p-4">
        {candidates.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-4 text-xs text-[#2D5F36]">
            <CheckCircle2 className="w-4 h-4" />
            <span>
              All uploaded Media Library images are already WebP/AVIF/SVG or modern formats.
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto">
            {candidates.map((item) => {
              const checked = effectiveSelectedIds.has(item.id);
              const rowRes = results[item.id];
              return (
                <label
                  key={item.id}
                  className={`flex items-center gap-2.5 p-2 rounded-lg border bg-white cursor-pointer transition-colors ${
                    checked ? 'border-[#D9A7B2]' : 'border-[#EFE8E1] opacity-75'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={running}
                    onChange={() => toggleId(item.id)}
                    className="accent-[#A56572] shrink-0"
                  />
                  <div className="w-9 h-7 rounded overflow-hidden bg-[#FAF7F4] border border-[#EFE8E1] shrink-0">
                    <EditorialImage
                      src={item.url}
                      alt={item.filename}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-[#34312F] truncate">
                      {item.filename}
                    </p>
                    <p
                      className="text-[10px] text-[#8C715B] tabular-nums truncate"
                      title={rowRes?.message}
                    >
                      {rowRes?.status === 'converting' && 'Converting...'}
                      {rowRes?.status === 'done' && (
                        <span className="text-[#2D5F36] font-medium">
                          WebP · {rowRes.message}
                        </span>
                      )}
                      {rowRes?.status === 'skipped' && (
                        <span>Skipped · {rowRes.message}</span>
                      )}
                      {rowRes?.status === 'error' && (
                        <span className="text-[#9E3535]">{rowRes.message}</span>
                      )}
                      {!rowRes && `${item.format} · ${formatAuditBytes(item.sizeBytes)}`}
                    </p>
                  </div>
                  {rowRes?.status === 'done' && <CheckCircle2 className="w-3.5 h-3.5 text-[#2D5F36] shrink-0" />}
                  {rowRes?.status === 'error' && <XCircle className="w-3.5 h-3.5 text-[#9E3535] shrink-0" />}
                </label>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
