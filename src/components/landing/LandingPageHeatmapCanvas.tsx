import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  LandingHeatmapDisplayMode,
  LandingPageHeatmapClick,
} from '../../types/landingPage';

interface LandingPageHeatmapCanvasProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  clicks: LandingPageHeatmapClick[];
  visible: boolean;
  opacity?: number;
  mode?: LandingHeatmapDisplayMode;
}

interface ProjectedPoint {
  click: LandingPageHeatmapClick;
  x: number;
  y: number;
  mappedByBlock: boolean;
}

/**
 * 256-entry thermal color lookup table (RGBA):
 * transparent -> cool blue -> cyan -> lime -> amber -> crimson
 */
const THERMAL_LUT = (() => {
  const lut = new Uint8ClampedArray(256 * 4);
  const stops: Array<{ pos: number; r: number; g: number; b: number; a: number }> = [
    { pos: 0.0, r: 37, g: 99, b: 235, a: 0 },
    { pos: 0.14, r: 37, g: 99, b: 235, a: 95 },
    { pos: 0.36, r: 6, g: 182, b: 212, a: 175 },
    { pos: 0.58, r: 132, g: 204, b: 22, a: 210 },
    { pos: 0.78, r: 249, g: 115, b: 22, a: 235 },
    { pos: 1.0, r: 220, g: 38, b: 38, a: 255 },
  ];

  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];
    for (let j = 0; j < stops.length - 1; j++) {
      if (t >= stops[j].pos && t <= stops[j + 1].pos) {
        s0 = stops[j];
        s1 = stops[j + 1];
        break;
      }
    }
    const span = Math.max(0.0001, s1.pos - s0.pos);
    const k = (t - s0.pos) / span;
    const base = i * 4;
    lut[base] = Math.round(s0.r + (s1.r - s0.r) * k);
    lut[base + 1] = Math.round(s0.g + (s1.g - s0.g) * k);
    lut[base + 2] = Math.round(s0.b + (s1.b - s0.b) * k);
    lut[base + 3] = Math.round(s0.a + (s1.a - s0.a) * k);
  }
  return lut;
})();

function projectClicksToContainer(
  container: HTMLDivElement,
  clicks: LandingPageHeatmapClick[]
): { width: number; height: number; points: ProjectedPoint[] } {
  const rect = container.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(container.scrollHeight || rect.height));

  const blockRects = new Map<string, { left: number; top: number; width: number; height: number }>();
  const nodes = container.querySelectorAll<HTMLElement>('[data-lp-block-id]');
  nodes.forEach((node) => {
    const id = node.dataset.lpBlockId;
    if (!id) return;
    const bRect = node.getBoundingClientRect();
    blockRects.set(id, {
      left: bRect.left - rect.left,
      top: bRect.top - rect.top + container.scrollTop,
      width: bRect.width,
      height: bRect.height,
    });
  });

  const points: ProjectedPoint[] = clicks.map((click) => {
    const blockBox = click.blockId ? blockRects.get(click.blockId) : undefined;
    if (blockBox && blockBox.width > 0 && blockBox.height > 0) {
      return {
        click,
        x: blockBox.left + (Math.max(0, Math.min(100, click.blockX)) / 100) * blockBox.width,
        y: blockBox.top + (Math.max(0, Math.min(100, click.blockY)) / 100) * blockBox.height,
        mappedByBlock: true,
      };
    }
    return {
      click,
      x: (Math.max(0, Math.min(100, click.xPct)) / 100) * width,
      y: (Math.max(0, Math.min(100, click.yPct)) / 100) * height,
      mappedByBlock: false,
    };
  });

  return { width, height, points };
}

export function LandingPageHeatmapCanvas({
  containerRef,
  clicks,
  visible,
  opacity = 0.72,
  mode = 'heat',
}: LandingPageHeatmapCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [points, setPoints] = useState<ProjectedPoint[]>([]);
  const [hovered, setHovered] = useState<ProjectedPoint | null>(null);

  const showHeat = mode === 'heat' || mode === 'both';
  const showPins = mode === 'pins' || mode === 'both';

  // Cap pin DOM nodes to keep rendering fast even with large click logs
  const visiblePins = useMemo(() => {
    if (!showPins) return [];
    return points.slice(0, 180);
  }, [showPins, points]);

  useEffect(() => {
    if (!visible) return;
    const container = containerRef.current;
    if (!container) return;

    const recompute = () => {
      const next = projectClicksToContainer(container, clicks);
      setSize({ width: next.width, height: next.height });
      setPoints(next.points);
    };

    recompute();

    const ro = new ResizeObserver(() => {
      recompute();
    });
    ro.observe(container);

    // Re-run once images finish loading so block heights match accurately
    const imgs = Array.from(container.querySelectorAll('img'));
    const onImgLoad = () => recompute();
    imgs.forEach((img) => {
      if (!img.complete) img.addEventListener('load', onImgLoad, { once: true });
    });

    const timer = window.setTimeout(recompute, 250);

    return () => {
      ro.disconnect();
      imgs.forEach((img) => img.removeEventListener('load', onImgLoad));
      window.clearTimeout(timer);
    };
  }, [containerRef, clicks, visible]);

  // Draw thermal intensity field using a downsampled offscreen canvas for crisp, smooth gradients
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !visible || !showHeat || size.width <= 0 || size.height <= 0) return;

    // Render at ~0.5x scale (capped to keep pixel loops instant even on tall pages)
    const maxDim = 1800;
    const baseScale = 0.5;
    const scale = Math.min(baseScale, maxDim / Math.max(size.width, size.height));
    const drawW = Math.max(1, Math.round(size.width * scale));
    const drawH = Math.max(1, Math.round(size.height * scale));

    canvas.width = drawW;
    canvas.height = drawH;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.clearRect(0, 0, drawW, drawH);
    if (points.length === 0) return;

    // Soft dark vignette so bright white landing pages show thermal bands cleanly
    const offscreen = document.createElement('canvas');
    offscreen.width = drawW;
    offscreen.height = drawH;
    const octx = offscreen.getContext('2d', { willReadFrequently: true });
    if (!octx) return;

    const radius = Math.max(18, Math.min(54, Math.round(size.width * 0.055))) * scale;
    // Normalize per-click alpha so sparse datasets are clearly visible and dense datasets peak naturally
    const perPointAlpha = Math.max(0.18, Math.min(0.58, 1.35 / Math.sqrt(Math.max(1, points.length * 0.65))));

    for (const pt of points) {
      const px = pt.x * scale;
      const py = pt.y * scale;
      const boost = pt.click.targetKind === 'cta' ? 1.25 : 1;
      const alpha = Math.min(0.85, perPointAlpha * boost);

      const grad = octx.createRadialGradient(px, py, 0, px, py, radius);
      grad.addColorStop(0, `rgba(0, 0, 0, ${alpha})`);
      grad.addColorStop(0.45, `rgba(0, 0, 0, ${alpha * 0.45})`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      octx.fillStyle = grad;
      octx.beginPath();
      octx.arc(px, py, radius, 0, Math.PI * 2);
      octx.fill();
    }

    const imgData = octx.getImageData(0, 0, drawW, drawH);
    const data = imgData.data;

    // Find max alpha in this view so the hottest hotspot always reaches crimson
    let maxAlpha = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > maxAlpha) maxAlpha = data[i];
    }
    if (maxAlpha === 0) return;

    const normFactor = 255 / Math.max(90, maxAlpha);
    for (let i = 0; i < data.length; i += 4) {
      const rawA = data[i + 3];
      if (rawA === 0) continue;
      const idx = Math.min(255, Math.round(rawA * normFactor));
      const lutIdx = idx * 4;
      data[i] = THERMAL_LUT[lutIdx];
      data[i + 1] = THERMAL_LUT[lutIdx + 1];
      data[i + 2] = THERMAL_LUT[lutIdx + 2];
      data[i + 3] = THERMAL_LUT[lutIdx + 3];
    }

    ctx.putImageData(imgData, 0, 0);
  }, [visible, showHeat, size.width, size.height, points]);

  if (!visible) return null;

  return (
    <div
      className="absolute inset-0 z-20 pointer-events-none overflow-hidden"
      aria-hidden="true"
    >
      {/* Subtle translucent veil while heat mode is active to heighten thermal contrast */}
      {showHeat && points.length > 0 && (
        <div
          className="absolute inset-0 bg-[#0F172A] transition-opacity duration-150"
          style={{ opacity: Math.min(0.28, opacity * 0.25) }}
        />
      )}

      {showHeat && (
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full transition-opacity duration-150"
          style={{ opacity: Math.max(0.15, Math.min(0.95, opacity)) }}
        />
      )}

      {showPins &&
        visiblePins.map((pt, index) => {
          const isCta = pt.click.targetKind === 'cta';
          const isLink = pt.click.targetKind === 'link';
          return (
            <button
              key={`${pt.click.id}-${index}`}
              type="button"
              className="absolute pointer-events-auto -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-[1.5px] border-white shadow-sm transition-transform hover:scale-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-crosshair"
              style={{
                left: `${pt.x}px`,
                top: `${pt.y}px`,
                backgroundColor: isCta
                  ? '#DC2626'
                  : isLink
                  ? '#0284C7'
                  : pt.click.targetKind === 'image'
                  ? '#D97706'
                  : '#34312F',
                opacity: 0.9,
              }}
              onMouseEnter={() => setHovered(pt)}
              onMouseLeave={() => setHovered((curr) => (curr === pt ? null : curr))}
              onFocus={() => setHovered(pt)}
              onBlur={() => setHovered((curr) => (curr === pt ? null : curr))}
            />
          );
        })}

      {hovered && (
        <div
          className="absolute z-30 -translate-x-1/2 -translate-y-[125%] px-2.5 py-1.5 rounded-lg bg-[#1F1B18] text-[#FAF7F4] text-[10px] leading-snug shadow-lg pointer-events-none max-w-[200px]"
          style={{
            left: `${Math.max(90, Math.min(size.width - 90, hovered.x))}px`,
            top: `${Math.max(46, hovered.y)}px`,
          }}
        >
          <div className="font-semibold truncate">
            {hovered.click.targetLabel ||
              (hovered.click.targetKind === 'cta'
                ? 'CTA Button'
                : hovered.click.targetKind === 'image'
                ? 'Image Click'
                : hovered.click.targetKind === 'link'
                ? 'Link Click'
                : 'Section Click')}
          </div>
          <div className="text-[#D6CCC2] capitalize tabular-nums">
            {hovered.click.blockType.replace('-', ' ')} · {hovered.click.device} ·{' '}
            {hovered.click.blockX.toFixed(0)}%, {hovered.click.blockY.toFixed(0)}%
          </div>
        </div>
      )}
    </div>
  );
}
