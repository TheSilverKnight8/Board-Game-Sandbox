import { centroid, closestOnSegment, dist, distToSegment, edgeMidpoint, pointInPolygon, rectBorderPoint, type Pt, type Rect } from '../../lib/board/geometry';
import { endpointPos, indexOf, nodePos, type Anchor, type BoardDoc, type Zone } from '../../lib/board/model';

/** Screen and table coordinates: screen = origin + table × zoom (zoom in points per millimetre). */
export interface Xf {
  ox: number;
  oy: number;
  zoom: number;
}

export const toScreen = (xf: Xf, p: Pt): Pt => [xf.ox + p[0] * xf.zoom, xf.oy + p[1] * xf.zoom];
export const toTable = (xf: Xf, s: Pt): Pt => [(s[0] - xf.ox) / xf.zoom, (s[1] - xf.oy) / xf.zoom];

export const NODE_R = 5.5;
export const TAB_H = 20;

/** The name tab drawn above a zone's top-left corner, in screen points. */
export function zoneTab(xf: Xf, zone: Zone, measure: (text: string) => number): Rect {
  const [x, y] = toScreen(xf, [zone.rect.x, zone.rect.y]);
  return { x, y: y - TAB_H, w: measure(zone.name || zone.id) + 16, h: TAB_H };
}

export type Hit =
  | { kind: 'node'; id: string }
  | { kind: 'channel'; id: string }
  | { kind: 'cell'; id: string }
  | { kind: 'zone-tab'; id: string }
  | { kind: 'zone-edge'; id: string }
  | { kind: 'zone-inside'; id: string };

/** The screen ends of a channel: node positions, or the edge of a zone facing the other end. */
export function channelEnds(doc: BoardDoc, xf: Xf, from: string, to: string): [Pt, Pt] | null {
  const index = indexOf(doc);
  const a = endpointPos(doc, from);
  const b = endpointPos(doc, to);
  if (!a || !b) return null;
  const fe = index.entities.get(from);
  const te = index.entities.get(to);
  const pa = fe?.kind === 'zone' ? rectBorderPoint(fe.zone.rect, b) : a;
  const pb = te?.kind === 'zone' ? rectBorderPoint(te.zone.rect, a) : b;
  return [toScreen(xf, pa), toScreen(xf, pb)];
}

/** What is under a screen point, topmost first: nodes, channels, cells, then zones. */
export function hitTest(doc: BoardDoc, xf: Xf, s: Pt, measure: (t: string) => number): Hit | null {
  const t = toTable(xf, s);
  for (let zi = doc.zones.length - 1; zi >= 0; zi--) {
    const z = doc.zones[zi];
    for (let i = z.nodes.length - 1; i >= 0; i--) if (dist(toScreen(xf, nodePos(z, z.nodes[i])), s) <= NODE_R + 3) return { kind: 'node', id: z.nodes[i].id };
  }
  for (const z of doc.zones)
    for (const c of z.channels) {
      const ends = channelEnds(doc, xf, c.from, c.to);
      if (ends && distToSegment(s, ends[0], ends[1]) <= 5) return { kind: 'channel', id: c.id };
    }
  for (let zi = doc.zones.length - 1; zi >= 0; zi--) {
    const z = doc.zones[zi];
    for (let i = z.cells.length - 1; i >= 0; i--) if (z.cells[i].points.length >= 3 && pointInPolygon(t, z.cells[i].points)) return { kind: 'cell', id: z.cells[i].id };
  }
  for (let zi = doc.zones.length - 1; zi >= 0; zi--) {
    const z = doc.zones[zi];
    const tab = zoneTab(xf, z, measure);
    if (s[0] >= tab.x && s[0] <= tab.x + tab.w && s[1] >= tab.y && s[1] <= tab.y + tab.h) return { kind: 'zone-tab', id: z.id };
    const [x0, y0] = toScreen(xf, [z.rect.x, z.rect.y]);
    const [x1, y1] = toScreen(xf, [z.rect.x + z.rect.w, z.rect.y + z.rect.h]);
    const inside = s[0] >= x0 && s[0] <= x1 && s[1] >= y0 && s[1] <= y1;
    const nearEdge = s[0] >= x0 - 4 && s[0] <= x1 + 4 && s[1] >= y0 - 4 && s[1] <= y1 + 4 && Math.min(Math.abs(s[0] - x0), Math.abs(s[0] - x1), Math.abs(s[1] - y0), Math.abs(s[1] - y1)) <= 4;
    if (nearEdge) return { kind: 'zone-edge', id: z.id };
    if (inside) return { kind: 'zone-inside', id: z.id };
  }
  return null;
}

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export function zoneHandles(xf: Xf, r: Rect): { h: Handle; p: Pt }[] {
  const [x0, y0] = toScreen(xf, [r.x, r.y]);
  const [x1, y1] = toScreen(xf, [r.x + r.w, r.y + r.h]);
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  return [
    { h: 'nw', p: [x0, y0] },
    { h: 'n', p: [mx, y0] },
    { h: 'ne', p: [x1, y0] },
    { h: 'e', p: [x1, my] },
    { h: 'se', p: [x1, y1] },
    { h: 's', p: [mx, y1] },
    { h: 'sw', p: [x0, y1] },
    { h: 'w', p: [x0, my] },
  ];
}

export function snapToGrid(p: Pt, step: number): Pt {
  return [Math.round(p[0] / step) * step, Math.round(p[1] / step) * step];
}

export interface Snapped {
  p: Pt;
  kind: 'corner' | 'edge' | 'grid' | 'none';
}

/**
 * Snapping for drawing (SPEC: snapping): to the corners of cells first, so neighbouring
 * cells share corners exactly, then onto their edges, then to the grid.
 */
export function snapPoint(doc: BoardDoc, xf: Xf, t: Pt, step: number, on: boolean, extra: Pt[] = []): Snapped {
  if (!on) return { p: t, kind: 'none' };
  const reach = 9 / xf.zoom;
  let best: Pt | null = null;
  let bestD = reach;
  for (const z of doc.zones)
    for (const c of z.cells)
      for (const p of c.points) {
        const d = dist(p, t);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
  for (const p of extra) {
    const d = dist(p, t);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (best) return { p: best, kind: 'corner' };
  const edgeReach = 6 / xf.zoom;
  let edgeBest: Pt | null = null;
  let edgeD = edgeReach;
  for (const z of doc.zones)
    for (const c of z.cells)
      for (let i = 0; i < c.points.length; i++) {
        const q = closestOnSegment(t, c.points[i], c.points[(i + 1) % c.points.length]);
        const d = dist(q, t);
        if (d < edgeD) {
          edgeD = d;
          edgeBest = q;
        }
      }
  if (edgeBest) return { p: edgeBest, kind: 'edge' };
  return { p: snapToGrid(t, step), kind: 'grid' };
}

export interface NodeSpot {
  anchor: Anchor;
  pos: Pt;
  label: string;
}

/** Where the node tool would place a node: the nearest cell centre, edge or corner in reach, else free. */
export function nodeSpot(doc: BoardDoc, xf: Xf, t: Pt, step: number, snapOn: boolean): NodeSpot {
  const reach = 12 / xf.zoom;
  let best: NodeSpot | null = null;
  let bestD = reach;
  const consider = (anchor: Anchor, pos: Pt, label: string) => {
    const d = dist(pos, t);
    if (d < bestD) {
      bestD = d;
      best = { anchor, pos, label };
    }
  };
  for (const z of doc.zones)
    for (const c of z.cells) {
      if (c.points.length < 3) continue;
      consider({ at: 'center', cell: c.id }, centroid(c.points), 'centre');
      c.points.forEach((p, i) => {
        consider({ at: 'vertex', cell: c.id, index: i }, p, 'corner');
        consider({ at: 'edge', cell: c.id, index: i }, edgeMidpoint(c.points, i), 'edge');
      });
    }
  if (best) return best;
  const pos = snapOn ? snapToGrid(t, step) : t;
  return { anchor: { at: 'free', pos }, pos, label: 'free' };
}

/** A channel end under a screen point: a node, or else the zone the point is in. */
export function endAt(doc: BoardDoc, xf: Xf, s: Pt, measure: (t: string) => number): string | null {
  const hit = hitTest(doc, xf, s, measure);
  if (!hit) return null;
  if (hit.kind === 'node') return hit.id;
  if (hit.kind === 'zone-tab' || hit.kind === 'zone-edge' || hit.kind === 'zone-inside') return hit.id;
  const e = indexOf(doc).entities.get(hit.id);
  if (!e) return null;
  // Over a cell, its centre node if it has one.
  if (e.kind === 'cell') {
    const centre = e.zone.nodes.find((n) => n.anchor.at === 'center' && n.anchor.cell === e.cell.id);
    if (centre) return centre.id;
  }
  return e.zone.id;
}
