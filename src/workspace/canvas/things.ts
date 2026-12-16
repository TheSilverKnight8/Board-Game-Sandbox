import type { Pt } from '../../lib/board/geometry';
import { indexOf, nodePos, seatCopyAt, seatCopyId, type BoardDoc, type BoardNode, type Zone } from '../../lib/board/model';
import { assetImage } from '../../lib/things/assetCache';
import { NO_SEAT_COLOR, type Component, type Face, type Holding, type Players, type Template } from '../../lib/things/model';
import { startComponents } from '../../lib/things/ops';
import { drawImageFit, faceBitmap, shapePath } from '../../lib/things/render';
import { toScreen, type Xf } from './hit';

/**
 * Things on the board (Stage 3): what each node starts the game with, drawn the way its
 * node type holds them (Caleb: stack, bag, hand or spread), resource counts beside nodes,
 * zone art, and each seat's copy of a per-seat zone (Caleb: draw once, copy per seat).
 */

/** What the board needs besides the board itself to draw things. */
export interface ThingsContext {
  players: Players;
  assets: ReadonlyMap<string, { hash: string }>;
  /** Bumped when an image or a font finishes loading. */
  version: number;
  dpr: number;
  /** In a playtest: what each place holds and counts, as the viewer sees it, in place of the starting setup. */
  play?: PlaySource;
}

/** A playtest's places, by node and seat (null for a node in a shared zone). */
export interface PlaySource {
  items(node: string, seat: number | null): Placed[];
  counts(node: string, seat: number | null): Record<string, number>;
}

// ---------------------------------------------------------------------------------
// Seat copies

export interface SeatCopyView {
  id: string;
  zone: Zone;
  seat: number;
  at: { x: number; y: number; degrees: number };
}

/** Every seat's copy of every per-seat zone: seats 2 and up (seat 1 has the zone itself). */
export function seatCopies(doc: BoardDoc, players: Players): SeatCopyView[] {
  const out: SeatCopyView[] = [];
  for (const z of doc.zones) {
    if (!z.perSeat) continue;
    for (let seat = 2; seat <= players.max; seat++) out.push({ id: seatCopyId(z.id, seat), zone: z, seat, at: seatCopyAt(z, seat) });
  }
  return out;
}

/**
 * The screen transform that carries a zone, drawn where it is, to its copy: about the
 * zone's middle, turned and moved to the copy's middle. Returned as [a, b, c, d, e, f].
 */
export function copyTransform(xf: Xf, c: SeatCopyView): [number, number, number, number, number, number] {
  const r = c.zone.rect;
  const s0 = toScreen(xf, [r.x + r.w / 2, r.y + r.h / 2]);
  const s1 = toScreen(xf, [c.at.x + r.w / 2, c.at.y + r.h / 2]);
  const a = (c.at.degrees * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return [cos, sin, -sin, cos, s1[0] - cos * s0[0] + sin * s0[1], s1[1] - sin * s0[0] - cos * s0[1]];
}

/** A screen point over a copy, taken back to where it is on the zone itself. */
export function fromCopy(xf: Xf, c: SeatCopyView, s: Pt): Pt {
  const [a, b, cc, d, e, f] = copyTransform(xf, c);
  const x = s[0] - e;
  const y = s[1] - f;
  // The inverse of a turn is its transpose.
  return [a * x + b * y, cc * x + d * y];
}

// ---------------------------------------------------------------------------------
// What a node holds, laid out

export interface Placed {
  template: Template;
  /** Null for a thing the viewer may not know (its back is drawn without its data). */
  component: Component | null;
  /** Null for a hidden thing whose template has no face called back: a plain back is drawn. */
  face: Face | null;
  owner: number | null;
  /** Its owner sees its front while the other seats see its back. */
  faceDown?: boolean;
}

/** Where one shown thing lies, for picking it up: a table rectangle turned about its middle. */
export interface Slot {
  /** Its place in what the node holds (0 is the top); -1 for a bag, which gives one at random. */
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
  degrees: number;
}

export interface NodeLayout {
  holds: Holding;
  items: Placed[];
  /** Where it sits on the table, in millimetres. */
  at: Pt;
  /** How much larger than life things are drawn, so they stay visible when zoomed out. */
  grow: number;
  /** The table rectangle its things take (before a seat copy's turn), for hit testing. */
  box: { x: number; y: number; w: number; h: number } | null;
  /** Each thing that can be picked up, bottom first. */
  slots: Slot[];
}

/** The smallest a thing is drawn on screen, in points. */
const MIN_PX = 12;
/** How many things a hand or a spread shows before it says how many more there are. */
const HAND_MAX = 7;
const SPREAD_MAX = 10;
const SPREAD_GAP = 2;
/** A bag is drawn this size on screen, whatever the zoom. */
const BAG_PX = 26;

function expand(doc: BoardDoc, node: BoardNode): Placed[] {
  const out: Placed[] = [];
  for (const t of node.things)
    for (const { component, template, copies } of startComponents(doc, t)) {
      const face = template.faces.find((f) => f.name === t.face) ?? template.faces[0];
      for (let i = 0; i < copies; i++) out.push({ template, component, face, owner: t.owner });
    }
  return out;
}

/** How a node's things lie: the starting setup, or in a playtest what the place holds now (`items`). */
export function layoutNode(doc: BoardDoc, zone: Zone, node: BoardNode, xf: Xf, items: Placed[] | null = null): NodeLayout | null {
  if (!items && node.things.length === 0) return null;
  items ??= expand(doc, node);
  if (items.length === 0) return null;
  const index = indexOf(doc);
  const holds = (node.type && index.nodeTypes.get(node.type)?.holds) || 'stack';
  const at = nodePos(zone, node);
  const biggest = Math.max(...items.map((p) => Math.max(p.template.size.w, p.template.size.h)));
  const grow = Math.max(1, MIN_PX / (biggest * xf.zoom));
  let box: NodeLayout['box'] = null;
  const slots: Slot[] = [];
  if (holds === 'stack') {
    const s = items[0].template.size;
    box = { x: at[0] - (s.w * grow) / 2, y: at[1] - (s.h * grow) / 2, w: s.w * grow, h: s.h * grow };
    slots.push({ index: 0, ...box, degrees: 0 });
  } else if (holds === 'bag') {
    const mm = BAG_PX / xf.zoom;
    box = { x: at[0] - mm / 2, y: at[1] - mm / 2, w: mm, h: mm };
    slots.push({ index: -1, ...box, degrees: 0 });
  } else if (holds === 'spread') {
    const shown = items.slice(0, SPREAD_MAX);
    const w = shown.reduce((n, p) => n + p.template.size.w * grow, 0) + SPREAD_GAP * grow * (shown.length - 1);
    const h = Math.max(...shown.map((p) => p.template.size.h * grow));
    box = { x: at[0] - w / 2, y: at[1] - h / 2, w, h };
    let x = box.x;
    shown.forEach((p, i) => {
      const pw = p.template.size.w * grow;
      const ph = p.template.size.h * grow;
      slots.push({ index: i, x, y: at[1] - ph / 2, w: pw, h: ph, degrees: 0 });
      x += pw + SPREAD_GAP * grow;
    });
  } else {
    const s = items[0].template.size;
    const n = Math.min(items.length, HAND_MAX);
    const w = s.w * grow * (1 + (n - 1) * 0.35);
    box = { x: at[0] - w / 2, y: at[1] - (s.h * grow) / 2 - 2 * grow, w, h: s.h * grow + 4 * grow };
    for (let i = 0; i < n; i++) {
      const c = handCentre(at, s.w, grow, i, n);
      const iw = items[i].template.size.w * grow;
      const ih = items[i].template.size.h * grow;
      slots.push({ index: i, x: c[0] - iw / 2, y: c[1] - ih / 2, w: iw, h: ih, degrees: (i - (n - 1) / 2) * 7 });
    }
  }
  return { holds, items, at, grow, box, slots };
}

/** The middle of the i-th of n things fanned out in a hand. */
function handCentre(at: Pt, w: number, grow: number, i: number, n: number): Pt {
  const k = i - (n - 1) / 2;
  return [at[0] + k * w * 0.35 * grow, at[1] + Math.abs(k) * 1.2 * grow];
}

/** Whether a table point is on a slot. */
export function onSlot(t: Pt, s: Slot): boolean {
  const cx = s.x + s.w / 2;
  const cy = s.y + s.h / 2;
  const a = (-s.degrees * Math.PI) / 180;
  const dx = t[0] - cx;
  const dy = t[1] - cy;
  const x = dx * Math.cos(a) - dy * Math.sin(a);
  const y = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(x) <= s.w / 2 && Math.abs(y) <= s.h / 2;
}

// ---------------------------------------------------------------------------------
// Drawing

function seatColor(tc: ThingsContext, owner: number | null): string | null {
  if (owner === null) return null;
  return tc.players.seats[owner - 1]?.color ?? NO_SEAT_COLOR;
}

/** Draws a thing with its middle at a table point, turned by `degrees`. */
function drawThing(ctx: CanvasRenderingContext2D, xf: Xf, tc: ThingsContext, p: Placed, centre: Pt, grow: number, degrees = 0, seatOverride: string | null = null) {
  const { w, h } = p.template.size;
  const [sx, sy] = toScreen(xf, centre);
  const dw = w * xf.zoom * grow;
  const dh = h * xf.zoom * grow;
  ctx.save();
  ctx.translate(sx, sy);
  if (degrees) ctx.rotate((degrees * Math.PI) / 180);
  ctx.shadowColor = 'rgba(0, 38, 87, 0.25)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1;
  if (p.face) {
    const pxPerMm = xf.zoom * grow * tc.dpr;
    const bmp = faceBitmap({ template: p.template, face: p.face, component: p.component, seatColor: seatOverride ?? seatColor(tc, p.owner), assets: tc.assets }, pxPerMm, tc.version);
    ctx.drawImage(bmp, -dw / 2, -dh / 2, dw, dh);
  } else {
    // A hidden thing with no back face of its own: a plain navy back.
    const path = shapePath(p.template.shape, -dw / 2, -dh / 2, dw, dh, p.template.corner * xf.zoom * grow);
    ctx.fillStyle = '#002657';
    ctx.fill(path);
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#faeeda';
    ctx.lineWidth = 1;
    ctx.stroke(path);
    if (Math.min(dw, dh) >= 14) {
      ctx.fillStyle = '#faeeda';
      ctx.font = `700 ${Math.round(Math.min(dw, dh) * 0.45)}px "Archivo Variable", ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', 0, 1);
    }
  }
  if (p.faceDown) {
    // The owner sees its front; a corner mark says the other seats see its back.
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#002657';
    ctx.beginPath();
    ctx.moveTo(dw / 2, -dh / 2);
    ctx.lineTo(dw / 2 - Math.min(10, dw / 3), -dh / 2);
    ctx.lineTo(dw / 2, -dh / 2 + Math.min(10, dh / 3));
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function badge(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, navy: string, cream: string) {
  ctx.save();
  ctx.font = '700 10px "Archivo Variable", ui-sans-serif, system-ui, sans-serif';
  const w = Math.max(16, ctx.measureText(text).width + 8);
  ctx.fillStyle = navy;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - 8, w, 16, 8);
  ctx.fill();
  ctx.fillStyle = cream;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

/**
 * Draws what a node starts with. `seat` is the seat whose copy of a per-seat zone this is
 * (its things are that seat's); null in shared zones, where each thing's owner counts.
 */
export function drawNodeThings(ctx: CanvasRenderingContext2D, xf: Xf, tc: ThingsContext, l: NodeLayout, seat: number | null, ink: { navy: string; cream: string }) {
  const own = seat !== null ? (tc.players.seats[seat - 1]?.color ?? NO_SEAT_COLOR) : null;
  const total = l.items.length;
  if (l.holds === 'stack') {
    const top = l.items[0];
    // A few edges under the top one show that more lie beneath.
    const under = Math.min(2, total - 1);
    for (let i = under; i >= 1; i--) {
      const { w, h } = top.template.size;
      const [sx, sy] = toScreen(xf, l.at);
      const dw = w * xf.zoom * l.grow;
      const dh = h * xf.zoom * l.grow;
      ctx.save();
      ctx.translate(sx + i * 2, sy + i * 2);
      ctx.fillStyle = ink.cream;
      ctx.strokeStyle = 'rgba(0, 38, 87, 0.45)';
      ctx.lineWidth = 1;
      const path = shapePath(top.template.shape, -dw / 2, -dh / 2, dw, dh, top.template.corner * xf.zoom * l.grow);
      ctx.fill(path);
      ctx.stroke(path);
      ctx.restore();
    }
    drawThing(ctx, xf, tc, top, l.at, l.grow, 0, own);
    if (total > 1) {
      const b = toScreen(xf, [l.box!.x + l.box!.w, l.box!.y]);
      badge(ctx, b[0], b[1], `×${total}`, ink.navy, ink.cream);
    }
    return;
  }
  if (l.holds === 'bag') {
    const [sx, sy] = toScreen(xf, l.at);
    const r = BAG_PX / 2;
    ctx.save();
    ctx.fillStyle = ink.navy;
    ctx.beginPath();
    // A pouch: a round body and a gathered neck.
    ctx.ellipse(sx, sy + r * 0.15, r * 0.95, r * 0.8, 0, 0, Math.PI * 2);
    ctx.moveTo(sx - r * 0.45, sy - r * 0.55);
    ctx.lineTo(sx - r * 0.3, sy - r);
    ctx.lineTo(sx + r * 0.3, sy - r);
    ctx.lineTo(sx + r * 0.45, sy - r * 0.55);
    ctx.fill();
    ctx.fillStyle = ink.cream;
    ctx.font = '700 11px "Archivo Variable", ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(total), sx, sy + r * 0.2);
    ctx.restore();
    return;
  }
  if (l.holds === 'spread') {
    const shown = l.items.slice(0, SPREAD_MAX);
    let x = l.box!.x;
    for (const p of shown) {
      const w = p.template.size.w * l.grow;
      drawThing(ctx, xf, tc, p, [x + w / 2, l.at[1]], l.grow, 0, own);
      x += w + SPREAD_GAP * l.grow;
    }
    if (total > shown.length) {
      const b = toScreen(xf, [l.box!.x + l.box!.w, l.at[1]]);
      badge(ctx, b[0] + 14, b[1], `+${total - shown.length}`, ink.navy, ink.cream);
    }
    return;
  }
  // A hand: fanned out, turned a little each.
  const shown = l.items.slice(0, HAND_MAX);
  const n = shown.length;
  const { w } = shown[0].template.size;
  shown.forEach((p, i) => {
    const k = i - (n - 1) / 2;
    drawThing(ctx, xf, tc, p, handCentre(l.at, w, l.grow, i, n), l.grow, k * 7, own);
  });
  if (total > n) {
    const b = toScreen(xf, [l.box!.x + l.box!.w, l.box!.y]);
    badge(ctx, b[0], b[1], `+${total - n}`, ink.navy, ink.cream);
  }
}

const CHIP_FONT = '600 10px "Archivo Variable", ui-sans-serif, system-ui, sans-serif';
let chipCtx: CanvasRenderingContext2D | null = null;

/** A node's resource chips, in screen points (before a seat copy's turn): for drawing them and for picking one up. */
export function resourceChips(xf: Xf, at: Pt, below: number, counts: Record<string, number>): { resource: string; text: string; x: number; y: number; w: number }[] {
  const entries = Object.entries(counts);
  if (entries.length === 0) return [];
  chipCtx ??= document.createElement('canvas').getContext('2d');
  if (chipCtx) chipCtx.font = CHIP_FONT;
  const [sx, sy] = toScreen(xf, at);
  const sized = entries.map(([resource, n]) => {
    const text = String(n);
    return { resource, text, w: 18 + (chipCtx ? chipCtx.measureText(text).width : text.length * 6) };
  });
  const total = sized.reduce((s, c) => s + c.w, 0) + 3 * (sized.length - 1);
  let x = sx - total / 2;
  const y = sy + below + 10;
  return sized.map((c) => {
    const chip = { ...c, x, y };
    x += c.w + 3;
    return chip;
  });
}

/** How far under a node's middle its resource chips go, in screen points. */
export function chipsBelow(xf: Xf, zone: Zone, node: BoardNode, l: NodeLayout | null, nodeR: number): number {
  const below = l?.box ? (l.box.y + l.box.h - nodePos(zone, node)[1]) * xf.zoom : nodeR;
  return Math.max(nodeR, below);
}

/** A node's resource counts, as small chips under it: its starting counts, or `counts` in a playtest. */
export function drawResources(ctx: CanvasRenderingContext2D, doc: BoardDoc, xf: Xf, tc: ThingsContext, zone: Zone, node: BoardNode, below: number, ink: { navy: string; surface: string }, counts: Record<string, number> = node.resources) {
  const chips = resourceChips(xf, nodePos(zone, node), below, counts);
  if (chips.length === 0) return;
  const index = indexOf(doc);
  ctx.save();
  ctx.font = CHIP_FONT;
  ctx.textBaseline = 'middle';
  for (const chip of chips) {
    const c = { ...chip, r: index.resources.get(chip.resource) };
    const { x, y } = chip;
    ctx.fillStyle = ink.surface;
    ctx.strokeStyle = 'rgba(0, 38, 87, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y - 8, c.w, 16, 8);
    ctx.fill();
    ctx.stroke();
    const img = c.r?.icon ? assetImage(c.r.icon, tc.assets.get(c.r.icon)?.hash) : null;
    if (img) drawImageFit(ctx, img, x + 2, y - 6, 12, 12, 'contain');
    else {
      ctx.fillStyle = c.r?.color ?? NO_SEAT_COLOR;
      ctx.beginPath();
      ctx.arc(x + 8, y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = ink.navy;
    ctx.fillText(c.text, x + 15, y + 0.5);
  }
  ctx.restore();
}

/**
 * A zone's art (Caleb: zones can show art): an image fitted inside the zone, or a
 * component (a board, a mat) at its real size in the zone's middle.
 */
export function drawZoneArt(ctx: CanvasRenderingContext2D, doc: BoardDoc, xf: Xf, tc: ThingsContext, zone: Zone, seat: number) {
  if (!zone.art) return;
  const index = indexOf(doc);
  const [x0, y0] = toScreen(xf, [zone.rect.x, zone.rect.y]);
  const w = zone.rect.w * xf.zoom;
  const h = zone.rect.h * xf.zoom;
  const asset = index.assets.get(zone.art);
  if (asset) {
    const img = assetImage(asset.id, asset.hash);
    if (img) drawImageFit(ctx, img, x0, y0, w, h, 'contain');
    return;
  }
  const c = index.components.get(zone.art);
  if (!c) return;
  const color = zone.perSeat ? (tc.players.seats[seat - 1]?.color ?? null) : null;
  const t = c.template;
  const bmp = faceBitmap({ template: t, face: t.faces[0], component: c.component, seatColor: color, assets: tc.assets }, xf.zoom * tc.dpr, tc.version);
  const dw = t.size.w * xf.zoom;
  const dh = t.size.h * xf.zoom;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, w, h);
  ctx.clip();
  ctx.drawImage(bmp, x0 + (w - dw) / 2, y0 + (h - dh) / 2, dw, dh);
  ctx.restore();
}
