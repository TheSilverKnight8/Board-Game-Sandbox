import { useCallback, useEffect, useRef, useState } from 'react';
import { cx } from '../components/ui';

export interface Insets {
  left: number;
  right: number;
  bottom: number;
}

interface View {
  /** Where the board's origin is, in points from the middle of the visible area. */
  x: number;
  y: number;
  zoom: number;
}

const GRID = 40;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;

function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/**
 * The board canvas, in the back of the workspace (SPEC: Editors and tooling). Stage 1
 * has an empty board to pan and zoom; the board editor arrives in Stage 2. Two-finger
 * scrolling pans and pinching zooms (a mouse: drag to pan, Cmd+wheel to zoom).
 */
export function BoardCanvas({ insets }: { insets: Insets }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 });
  const [panning, setPanning] = useState(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const centre = useCallback(() => ({ x: insets.left + (size.w - insets.left - insets.right) / 2, y: (size.h - insets.bottom) / 2 }), [insets, size]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx || size.w === 0) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = cssVar('--surface') || '#fff8ee';
    ctx.fillRect(0, 0, size.w, size.h);

    const c = centre();
    const ox = c.x + view.x;
    const oy = c.y + view.y;
    let step = GRID * view.zoom;
    while (step < 14) step *= 5;
    const dot = cssVar('--grid-strong') || '#ccc';
    ctx.fillStyle = dot;
    const startX = ox - Math.ceil(ox / step) * step;
    const startY = oy - Math.ceil(oy / step) * step;
    const r = step > 40 ? 1.5 : 1.1;
    for (let x = startX; x <= size.w; x += step) for (let y = startY; y <= size.h; y += step) ctx.fillRect(x - r / 2, y - r / 2, r, r);

    // The board's origin.
    ctx.strokeStyle = cssVar('--navy') || '#002657';
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ox - 10, oy + 0.5);
    ctx.lineTo(ox + 10, oy + 0.5);
    ctx.moveTo(ox + 0.5, oy - 10);
    ctx.lineTo(ox + 0.5, oy + 10);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }, [size, view, centre]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = viewRef.current;
      if (e.ctrlKey || e.metaKey) {
        const rect = canvas.getBoundingClientRect();
        const c = centre();
        const px = e.clientX - rect.left - c.x;
        const py = e.clientY - rect.top - c.y;
        const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * Math.exp(-e.deltaY * 0.01)));
        const k = zoom / v.zoom;
        setView({ zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k });
      } else {
        setView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
      }
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [centre]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    const canvas = canvasRef.current!;
    canvas.setPointerCapture(e.pointerId);
    const start = { px: e.clientX, py: e.clientY, ...viewRef.current };
    setPanning(true);
    const move = (ev: PointerEvent) => setView({ ...viewRef.current, x: start.x + ev.clientX - start.px, y: start.y + ev.clientY - start.py });
    const up = () => {
      setPanning(false);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
    };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
  };

  return (
    <div className="absolute inset-0">
      <canvas ref={canvasRef} data-testid="board-canvas" onPointerDown={onPointerDown} className={cx('absolute inset-0 h-full w-full touch-none', panning ? 'cursor-grabbing' : 'cursor-grab')} />
      <div className="pointer-events-none absolute top-0 flex items-center justify-center" style={{ left: insets.left, right: insets.right, bottom: insets.bottom, top: 0 }}>
        <p className="chrome rounded-full border border-line bg-surface/90 px-4 py-1.5 text-sm text-muted">The board editor arrives in Stage 2.</p>
      </div>
      <button
        type="button"
        title="Back to the origin at 100%"
        onClick={() => setView({ x: 0, y: 0, zoom: 1 })}
        className="chrome absolute rounded-lg border border-line bg-surface/90 px-2 py-1 font-mono text-[0.75rem] text-muted shadow-card hover:text-ink"
        style={{ right: insets.right + 10, bottom: insets.bottom + 10 }}
        data-testid="zoom"
      >
        {Math.round(view.zoom * 100)}%
      </button>
    </div>
  );
}
