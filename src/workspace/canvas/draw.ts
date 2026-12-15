import { centroid, type Pt } from '../../lib/board/geometry';
import { cellFill, indexOf, nodePos, type BoardDoc, type SavedLayout } from '../../lib/board/model';
import { gridStep, gridSteps, type Unit } from '../../lib/board/units';
import { NODE_R, TAB_H, channelEnds, toScreen, zoneHandles, zoneTab, type Xf } from './hit';

export interface Palette {
  surface: string;
  table: string;
  zone: string;
  line: string;
  navy: string;
  accent: string;
  grid: string;
  muted: string;
  cream: string;
}

export function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    surface: v('--surface', '#fff8ee'),
    table: v('--raised', '#f4e4ca'),
    zone: v('--surface', '#fff8ee'),
    line: v('--line', '#d7cdbc'),
    navy: v('--navy', '#002657'),
    accent: v('--accent', '#fc3f3f'),
    grid: v('--grid-strong', '#ccc'),
    muted: v('--muted', '#555'),
    cream: v('--brand-cream', '#faeeda'),
  };
}

export const FONT = '600 12px "Archivo Variable", ui-sans-serif, system-ui, sans-serif';
const SMALL_FONT = '500 11px "Archivo Variable", ui-sans-serif, system-ui, sans-serif';

export interface Overlay {
  selected: ReadonlySet<string>;
  hover: string | null;
  /** A shape being drawn: table points, closed or not. */
  drawing?: { points: Pt[]; closed: boolean; cursor?: Pt | null } | null;
  /** A rectangle being dragged out (zone, cell or selection), in table points or screen points. */
  rect?: { a: Pt; b: Pt; space: 'table' | 'screen'; style: 'zone' | 'cell' | 'select' } | null;
  /** A channel being drawn, in screen points. */
  link?: { from: Pt; to: Pt; target: string | null } | null;
  /** Where the next point or node would go, and why. */
  marker?: { p: Pt; kind: string } | null;
  /** A saved layout following the pointer. */
  ghost?: { layout: SavedLayout; at: Pt; degrees: number } | null;
}

function alpha(hex: string, a: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function polygon(ctx: CanvasRenderingContext2D, xf: Xf, pts: readonly Pt[]) {
  ctx.beginPath();
  pts.forEach((p, i) => {
    const [x, y] = toScreen(xf, p);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
}

function arrowHead(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, color: string) {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const s = 7;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(mx + Math.cos(ang) * s, my + Math.sin(ang) * s);
  ctx.lineTo(mx + Math.cos(ang + 2.5) * s, my + Math.sin(ang + 2.5) * s);
  ctx.lineTo(mx + Math.cos(ang - 2.5) * s, my + Math.sin(ang - 2.5) * s);
  ctx.closePath();
  ctx.fill();
}

export function drawGrid(ctx: CanvasRenderingContext2D, xf: Xf, w: number, h: number, unit: Unit, pal: Palette) {
  const step = gridStep(unit, xf.zoom);
  const steps = gridSteps(unit);
  const major = steps.find((s) => s >= step * 4.9) ?? step * 10;
  const px = step * xf.zoom;
  const x0 = Math.floor(-xf.ox / xf.zoom / step) * step;
  const y0 = Math.floor(-xf.oy / xf.zoom / step) * step;
  for (let x = x0; x * xf.zoom + xf.ox <= w; x += step) {
    const sx = x * xf.zoom + xf.ox;
    const isMajorX = Math.abs(x / major - Math.round(x / major)) < 1e-6;
    for (let y = y0; y * xf.zoom + xf.oy <= h; y += step) {
      const sy = y * xf.zoom + xf.oy;
      const isMajor = isMajorX && Math.abs(y / major - Math.round(y / major)) < 1e-6;
      const r = isMajor ? 2 : px > 30 ? 1.4 : 1;
      ctx.fillStyle = isMajor ? alpha(pal.navy, 0.35) : pal.grid;
      ctx.fillRect(sx - r / 2, sy - r / 2, r, r);
    }
  }
}

export function drawBoard(ctx: CanvasRenderingContext2D, doc: BoardDoc, xf: Xf, pal: Palette, ov: Overlay) {
  const index = indexOf(doc);
  const measure = (t: string) => {
    ctx.font = FONT;
    return ctx.measureText(t).width;
  };

  // Zones: the physical boards, mats and areas on the table.
  for (const z of doc.zones) {
    const [x0, y0] = toScreen(xf, [z.rect.x, z.rect.y]);
    const w = z.rect.w * xf.zoom;
    const h = z.rect.h * xf.zoom;
    const sel = ov.selected.has(z.id);
    ctx.fillStyle = pal.zone;
    ctx.shadowColor = 'rgba(0, 38, 87, 0.12)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillRect(x0, y0, w, h);
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = sel ? 2 : 1;
    ctx.strokeStyle = sel ? pal.accent : ov.hover === z.id ? alpha(pal.navy, 0.6) : alpha(pal.navy, 0.35);
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);
    const tab = zoneTab(xf, z, measure);
    ctx.fillStyle = sel ? pal.accent : pal.navy;
    ctx.fillRect(tab.x, tab.y, tab.w, TAB_H);
    ctx.fillStyle = pal.cream;
    ctx.font = FONT;
    ctx.textBaseline = 'middle';
    ctx.fillText(z.name || z.id, tab.x + 8, tab.y + TAB_H / 2 + 0.5);
  }

  // Cells.
  for (const z of doc.zones)
    for (const c of z.cells) {
      if (c.points.length < 2) continue;
      polygon(ctx, xf, c.points);
      const fill = cellFill(doc, z, c);
      ctx.fillStyle = fill ? alpha(fill, 0.55) : alpha(pal.navy, 0.05);
      ctx.fill();
      const sel = ov.selected.has(c.id);
      ctx.lineWidth = sel ? 2.5 : ov.hover === c.id ? 1.6 : 1;
      ctx.strokeStyle = sel ? pal.accent : alpha(pal.navy, ov.hover === c.id ? 0.8 : 0.55);
      ctx.stroke();
    }

  // Channels.
  for (const z of doc.zones)
    for (const c of z.channels) {
      const ends = channelEnds(doc, xf, c.from, c.to);
      if (!ends) continue;
      const type = c.type ? index.channelTypes.get(c.type) : undefined;
      const sel = ov.selected.has(c.id);
      const color = sel ? pal.accent : type?.color ?? alpha(pal.navy, 0.7);
      ctx.strokeStyle = color;
      ctx.lineWidth = sel ? 3 : ov.hover === c.id ? 2.6 : 2;
      ctx.setLineDash(c.shown ? [] : [5, 4]);
      ctx.beginPath();
      ctx.moveTo(...ends[0]);
      ctx.lineTo(...ends[1]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (type?.direction === 'one_way') arrowHead(ctx, ends[0], ends[1], color);
    }

  // Nodes.
  const showNames = xf.zoom >= 1.2;
  for (const z of doc.zones)
    for (const n of z.nodes) {
      const [x, y] = toScreen(xf, nodePos(z, n));
      const type = n.type ? index.nodeTypes.get(n.type) : undefined;
      const sel = ov.selected.has(n.id);
      ctx.beginPath();
      if (n.anchor.at === 'free') ctx.rect(x - NODE_R, y - NODE_R, NODE_R * 2, NODE_R * 2);
      else ctx.arc(x, y, NODE_R, 0, Math.PI * 2);
      ctx.fillStyle = type?.color ?? pal.surface;
      ctx.fill();
      ctx.lineWidth = sel ? 2.5 : 1.5;
      ctx.strokeStyle = sel ? pal.accent : ov.hover === n.id ? pal.navy : alpha(pal.navy, 0.85);
      ctx.stroke();
      if (sel) {
        ctx.beginPath();
        ctx.arc(x, y, NODE_R + 4, 0, Math.PI * 2);
        ctx.strokeStyle = alpha(pal.accent, 0.5);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (showNames && n.name) {
        ctx.font = SMALL_FONT;
        ctx.textBaseline = 'middle';
        ctx.fillStyle = pal.navy;
        ctx.fillText(n.name, x + NODE_R + 4, y);
      }
    }

  // Handles on a single selected zone.
  if (ov.selected.size === 1) {
    const only = index.entities.get([...ov.selected][0]);
    if (only?.kind === 'zone')
      for (const { p } of zoneHandles(xf, only.zone.rect)) {
        ctx.fillStyle = pal.surface;
        ctx.strokeStyle = pal.accent;
        ctx.lineWidth = 1.5;
        ctx.fillRect(p[0] - 4, p[1] - 4, 8, 8);
        ctx.strokeRect(p[0] - 4 + 0.5, p[1] - 4 + 0.5, 7, 7);
      }
  }

  drawOverlay(ctx, xf, pal, ov);
}

function drawOverlay(ctx: CanvasRenderingContext2D, xf: Xf, pal: Palette, ov: Overlay) {
  if (ov.ghost) {
    const { layout, at, degrees } = ov.ghost;
    const a = (degrees * Math.PI) / 180;
    const place = (p: Pt): Pt => [at[0] + p[0] * Math.cos(a) - p[1] * Math.sin(a), at[1] + p[0] * Math.sin(a) + p[1] * Math.cos(a)];
    ctx.globalAlpha = 0.6;
    const cells = new Map(layout.cells.map((c) => [c.key, c.points.map(place)]));
    for (const pts of cells.values()) {
      polygon(ctx, xf, pts);
      ctx.fillStyle = alpha(pal.accent, 0.12);
      ctx.fill();
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    for (const n of layout.nodes) {
      const pos = n.anchor.at === 'free' ? place(n.anchor.pos) : (() => {
        const pts = cells.get(n.anchor.cell) ?? [];
        if (n.anchor.at === 'center') return centroid(pts);
        const i = n.anchor.index % Math.max(1, pts.length);
        return n.anchor.at === 'vertex' ? pts[i] : ([(pts[i][0] + pts[(i + 1) % pts.length][0]) / 2, (pts[i][1] + pts[(i + 1) % pts.length][1]) / 2] as Pt);
      })();
      if (!pos) continue;
      const [x, y] = toScreen(xf, pos);
      ctx.beginPath();
      ctx.arc(x, y, NODE_R - 1, 0, Math.PI * 2);
      ctx.fillStyle = pal.surface;
      ctx.fill();
      ctx.strokeStyle = pal.accent;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  if (ov.rect) {
    const a = ov.rect.space === 'table' ? toScreen(xf, ov.rect.a) : ov.rect.a;
    const b = ov.rect.space === 'table' ? toScreen(xf, ov.rect.b) : ov.rect.b;
    const x = Math.min(a[0], b[0]);
    const y = Math.min(a[1], b[1]);
    const w = Math.abs(a[0] - b[0]);
    const h = Math.abs(a[1] - b[1]);
    if (ov.rect.style === 'select') {
      ctx.fillStyle = alpha(pal.navy, 0.06);
      ctx.fillRect(x, y, w, h);
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = alpha(pal.navy, 0.7);
    } else {
      ctx.fillStyle = ov.rect.style === 'zone' ? alpha(pal.surface, 0.8) : alpha(pal.accent, 0.1);
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = pal.accent;
    }
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 0.5, y + 0.5, w, h);
    ctx.setLineDash([]);
  }

  if (ov.drawing && ov.drawing.points.length) {
    const pts = ov.drawing.cursor ? [...ov.drawing.points, ov.drawing.cursor] : ov.drawing.points;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [x, y] = toScreen(xf, p);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    for (const p of ov.drawing.points) {
      const [x, y] = toScreen(xf, p);
      ctx.fillStyle = pal.surface;
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 1.5;
      ctx.fillRect(x - 3.5, y - 3.5, 7, 7);
      ctx.strokeRect(x - 3.5, y - 3.5, 7, 7);
    }
  }

  if (ov.link) {
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(...ov.link.from);
    ctx.lineTo(...ov.link.to);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (ov.marker) {
    const [x, y] = toScreen(xf, ov.marker.p);
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (ov.marker.kind === 'grid' || ov.marker.kind === 'free' || ov.marker.kind === 'none') {
      ctx.moveTo(x - 6, y);
      ctx.lineTo(x + 6, y);
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x, y + 6);
    } else ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.stroke();
    if (ov.marker.kind !== 'none' && ov.marker.kind !== 'grid') {
      ctx.font = SMALL_FONT;
      ctx.fillStyle = pal.accent;
      ctx.textBaseline = 'bottom';
      ctx.fillText(ov.marker.kind, x + 9, y - 6);
    }
  }
}
