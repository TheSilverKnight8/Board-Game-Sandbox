import { centroid, type Pt } from '../../lib/board/geometry';
import { cellFill, indexOf, nodePos, type BoardDoc, type SavedLayout, type Zone } from '../../lib/board/model';
import { gridStep, gridSteps, type Unit } from '../../lib/board/units';
import { NODE_R, SEAT_SWATCH, TAB_H, channelEnds, tabLabel, toScreen, zoneHandles, zoneTab, type Xf } from './hit';
import { chipsBelow, copyTransform, drawNodeThings, drawResources, drawZoneArt, layoutNode, seatCopies, type SeatCopyView, type ThingsContext } from './things';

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
  /** The node a component dragged from the project tree would land on. */
  dropOn?: string | null;
  /** In a playtest: the place being looked at, and the place a dragged thing would go to (a node, and the seat of its copy). */
  play?: {
    inspected: { node: string; seat: number | null } | null;
    target: { node: string; seat: number | null } | null;
    /** The rules' question: its choices on the board, a thing (by its index in the place) or a node itself (index null). */
    choices?: { node: string; seat: number | null; index: number | null; picked: boolean }[];
  };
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

export function drawBoard(ctx: CanvasRenderingContext2D, doc: BoardDoc, xf: Xf, pal: Palette, ov: Overlay, tc: ThingsContext | null = null) {
  const index = indexOf(doc);
  // Each seat's copy of a per-seat zone lies on the table like any zone, under the zones themselves.
  if (tc)
    for (const c of seatCopies(doc, tc.players)) {
      ctx.save();
      ctx.transform(...copyTransform(xf, c));
      drawZones(ctx, doc, [c.zone], xf, pal, ov, tc, c);
      ctx.restore();
    }
  drawZones(ctx, doc, doc.zones, xf, pal, ov, tc, null);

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

/**
 * Zones with their art, cells, channels, things and nodes, in layers. For a seat's copy,
 * the canvas is already turned and moved to it; only the zone's own channels are drawn.
 */
function drawZones(ctx: CanvasRenderingContext2D, doc: BoardDoc, zones: readonly Zone[], xf: Xf, pal: Palette, ov: Overlay, tc: ThingsContext | null, copy: SeatCopyView | null) {
  const index = indexOf(doc);
  const measure = (t: string) => {
    ctx.font = FONT;
    return ctx.measureText(t).width;
  };
  const zoneSel = (z: Zone) => ov.selected.has(copy ? copy.id : z.id);
  const zoneHover = (z: Zone) => ov.hover === (copy ? copy.id : z.id);
  const seatOf = (z: Zone) => (copy ? copy.seat : z.perSeat ? 1 : null);

  // Zones: the physical boards, mats and areas on the table.
  for (const z of zones) {
    const [x0, y0] = toScreen(xf, [z.rect.x, z.rect.y]);
    const w = z.rect.w * xf.zoom;
    const h = z.rect.h * xf.zoom;
    const sel = zoneSel(z);
    ctx.fillStyle = pal.zone;
    ctx.shadowColor = 'rgba(0, 38, 87, 0.12)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillRect(x0, y0, w, h);
    ctx.shadowColor = 'transparent';
    if (tc) drawZoneArt(ctx, doc, xf, tc, z, seatOf(z) ?? 1);
    ctx.lineWidth = sel ? 2 : 1;
    ctx.strokeStyle = sel ? pal.accent : zoneHover(z) ? alpha(pal.navy, 0.6) : alpha(pal.navy, 0.35);
    if (copy) ctx.setLineDash([6, 3]);
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);
    ctx.setLineDash([]);
    const seat = seatOf(z);
    const label = tabLabel(z, seat ?? 1, tc?.players ?? null);
    const tab = zoneTab(xf, z, measure, label);
    ctx.fillStyle = sel ? pal.accent : pal.navy;
    ctx.fillRect(tab.x, tab.y, tab.w, TAB_H);
    ctx.fillStyle = pal.cream;
    ctx.font = FONT;
    ctx.textBaseline = 'middle';
    ctx.fillText(label, tab.x + 8, tab.y + TAB_H / 2 + 0.5);
    if (seat !== null && tc) {
      // Whose copy it is: the seat's colour at the end of the tab.
      ctx.fillStyle = tc.players.seats[seat - 1]?.color ?? pal.muted;
      ctx.fillRect(tab.x + tab.w - SEAT_SWATCH - 6, tab.y + (TAB_H - SEAT_SWATCH) / 2, SEAT_SWATCH, SEAT_SWATCH);
      ctx.strokeStyle = pal.cream;
      ctx.lineWidth = 1;
      ctx.strokeRect(tab.x + tab.w - SEAT_SWATCH - 6 + 0.5, tab.y + (TAB_H - SEAT_SWATCH) / 2 + 0.5, SEAT_SWATCH - 1, SEAT_SWATCH - 1);
    }
  }

  // Cells.
  for (const z of zones)
    for (const c of z.cells) {
      if (c.points.length < 2) continue;
      polygon(ctx, xf, c.points);
      const fill = cellFill(doc, z, c);
      ctx.fillStyle = fill ? alpha(fill, z.art ? 0.35 : 0.55) : alpha(pal.navy, z.art ? 0.02 : 0.05);
      ctx.fill();
      const sel = !copy && ov.selected.has(c.id);
      ctx.lineWidth = sel ? 2.5 : !copy && ov.hover === c.id ? 1.6 : 1;
      ctx.strokeStyle = sel ? pal.accent : alpha(pal.navy, !copy && ov.hover === c.id ? 0.8 : 0.55);
      ctx.stroke();
    }

  // Channels: a copy shows only those that stay inside its zone.
  const inZone = (z: Zone, id: string) => id === z.id || z.nodes.some((n) => n.id === id);
  for (const z of zones)
    for (const c of z.channels) {
      if (copy && !(inZone(z, c.from) && inZone(z, c.to))) continue;
      const ends = channelEnds(doc, xf, c.from, c.to);
      if (!ends) continue;
      const type = c.type ? index.channelTypes.get(c.type) : undefined;
      const sel = !copy && ov.selected.has(c.id);
      const color = sel ? pal.accent : type?.color ?? alpha(pal.navy, 0.7);
      ctx.strokeStyle = color;
      ctx.lineWidth = sel ? 3 : !copy && ov.hover === c.id ? 2.6 : 2;
      ctx.setLineDash(c.shown ? [] : [5, 4]);
      ctx.beginPath();
      ctx.moveTo(...ends[0]);
      ctx.lineTo(...ends[1]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (type?.direction === 'one_way') arrowHead(ctx, ends[0], ends[1], color);
    }

  // What nodes hold (the starting setup, or in a playtest what they hold now), then their resource counts.
  const holding = new Map<string, number>();
  if (tc)
    for (const z of zones)
      for (const n of z.nodes) {
        const seat = seatOf(z);
        const items = tc.play ? tc.play.items(n.id, seat) : null;
        holding.set(n.id, items ? items.length : n.things.length);
        const l = layoutNode(doc, z, n, xf, items);
        // In a playtest each thing shows its own owner's colour.
        if (l) drawNodeThings(ctx, xf, tc, l, tc.play ? null : seat, { navy: pal.navy, cream: pal.cream });
        // The rules' choices among what it holds: each thing that shows is outlined.
        if (l)
          for (const c of ov.play?.choices ?? []) {
            if (c.node !== n.id || c.seat !== seat || c.index === null) continue;
            const slot = l.slots.find((x) => x.index === c.index);
            if (!slot) continue;
            const [sx, sy] = toScreen(xf, [slot.x, slot.y]);
            ctx.setLineDash(c.picked ? [] : [5, 3]);
            ctx.lineWidth = c.picked ? 3 : 2;
            ctx.strokeStyle = pal.accent;
            ctx.strokeRect(sx - 3, sy - 3, slot.w * xf.zoom + 6, slot.h * xf.zoom + 6);
            ctx.setLineDash([]);
          }
        drawResources(ctx, doc, xf, tc, z, n, chipsBelow(xf, z, n, l, NODE_R), { navy: pal.navy, surface: pal.surface }, tc.play ? tc.play.counts(n.id, seat) : n.resources);
      }
  const at = (p: { node: string; seat: number | null } | null | undefined, z: Zone, id: string) => !!p && p.node === id && p.seat === seatOf(z);

  // Nodes.
  const showNames = xf.zoom >= 1.2;
  for (const z of zones)
    for (const n of z.nodes) {
      const [x, y] = toScreen(xf, nodePos(z, n));
      const type = n.type ? index.nodeTypes.get(n.type) : undefined;
      const sel = ov.selected.has(n.id) || at(ov.play?.inspected, z, n.id);
      const dropOn = (ov.dropOn === n.id && !copy) || at(ov.play?.target, z, n.id);
      const hover = ov.hover === n.id || dropOn;
      ctx.beginPath();
      if (n.anchor.at === 'free') ctx.rect(x - NODE_R, y - NODE_R, NODE_R * 2, NODE_R * 2);
      else ctx.arc(x, y, NODE_R, 0, Math.PI * 2);
      // Over what it holds, a node is only outlined, so the things show.
      if (!tc || !holding.get(n.id)) {
        ctx.fillStyle = type?.color ?? pal.surface;
        ctx.fill();
      }
      ctx.lineWidth = sel ? 2.5 : 1.5;
      ctx.strokeStyle = sel ? pal.accent : hover ? pal.navy : alpha(pal.navy, 0.85);
      ctx.stroke();
      // A choice of the rules' question here that is not a thing showing on top: the node is ringed.
      const ringed = (ov.play?.choices ?? []).filter((c) => c.node === n.id && c.seat === seatOf(z) && (c.index === null || !visibleSlot(doc, z, n, xf, tc, seatOf(z), c.index)));
      if (ringed.length) {
        const picked = ringed.some((c) => c.picked);
        ctx.beginPath();
        ctx.arc(x, y, NODE_R + 9, 0, Math.PI * 2);
        ctx.setLineDash(picked ? [] : [5, 3]);
        ctx.lineWidth = picked ? 3 : 2;
        ctx.strokeStyle = pal.accent;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (sel || dropOn) {
        ctx.beginPath();
        ctx.arc(x, y, NODE_R + 4, 0, Math.PI * 2);
        ctx.strokeStyle = alpha(pal.accent, sel && !dropOn ? 0.5 : 0.9);
        ctx.lineWidth = sel && !dropOn ? 1.5 : 2.5;
        ctx.stroke();
      }
      if (showNames && n.name) {
        ctx.font = SMALL_FONT;
        ctx.textBaseline = 'middle';
        ctx.fillStyle = pal.navy;
        ctx.fillText(n.name, x + NODE_R + 4, y);
      }
    }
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

/** Whether the thing at an index of a node shows on the board as a slot of its own (not under the top of a stack, nor in a bag). */
function visibleSlot(doc: BoardDoc, z: Zone, n: Zone['nodes'][number], xf: Xf, tc: ThingsContext | null | undefined, seat: number | null, index: number): boolean {
  if (!tc?.play) return false;
  const l = layoutNode(doc, z, n, xf, tc.play.items(n.id, seat));
  return !!l?.slots.some((x) => x.index === index);
}
