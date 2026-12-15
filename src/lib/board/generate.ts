import { centroid, dist, distToSegment, ptKey, SAME, type Pt } from './geometry';
import type { Anchor } from './model';

/**
 * The grid generators (SPEC: the board editor includes hex and square grid generators).
 * A generator lays out cells and, as chosen (Caleb: cells plus options), places nodes on
 * their centres, edges and corners and connects neighbours with channels. Squares are
 * rectangles with equal sides; rectangles with a gap between them are card or tile spaces.
 */

export interface NodeOptions {
  center: boolean;
  edge: boolean;
  vertex: boolean;
  centerType: string | null;
  edgeType: string | null;
  vertexType: string | null;
}

export interface ChannelOptions {
  /** Between the centre nodes of neighbouring cells (orthogonal neighbours on a rectangle grid). */
  centers: boolean;
  centersType: string | null;
  /** Rectangle grids: between centre nodes of diagonal neighbours. */
  diagonal: boolean;
  diagonalType: string | null;
  /** Along every cell edge, corner to corner (through the edge's node when there is one). */
  edges: boolean;
  edgesType: string | null;
}

export type GridSpec =
  | {
      shape: 'hex';
      orientation: 'flat' | 'pointy';
      /** Across the flats, in mm. */
      size: number;
      layout: 'rect' | 'hexagon';
      cols: number;
      rows: number;
      /** Rings around the middle cell, for the hexagon layout. */
      radius: number;
      nodes: NodeOptions;
      channels: ChannelOptions;
    }
  | {
      shape: 'rect';
      width: number;
      height: number;
      gap: number;
      cols: number;
      rows: number;
      nodes: NodeOptions;
      channels: ChannelOptions;
    };

/** A generated grid with local keys, centred on (0, 0). `ops.ts` turns keys into IDs. */
export interface GeneratedGrid {
  cells: { key: string; points: Pt[] }[];
  nodes: { key: string; type: string | null; anchor: Anchor }[];
  channels: { key: string; type: string | null; from: string; to: string }[];
}

export const GRID_LIMIT = 2500;

export function gridCellCount(spec: GridSpec): number {
  if (spec.shape === 'hex' && spec.layout === 'hexagon') return 3 * spec.radius * (spec.radius + 1) + 1;
  return spec.cols * spec.rows;
}

function hexPoints(c: Pt, R: number, flat: boolean): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < 6; i++) {
    const a = ((flat ? 0 : 30) + 60 * i) * (Math.PI / 180);
    out.push([c[0] + R * Math.cos(a), c[1] + R * Math.sin(a)]);
  }
  return out;
}

export function generateGrid(spec: GridSpec): GeneratedGrid {
  const count = gridCellCount(spec);
  if (count < 1) throw new Error('The grid has no cells.');
  if (count > GRID_LIMIT) throw new Error(`That is ${count} cells; one grid can have at most ${GRID_LIMIT}.`);

  const raw: { points: Pt[]; col: number; row: number }[] = [];
  let neighbour: (a: Pt, b: Pt) => 'ortho' | 'diag' | null;

  if (spec.shape === 'hex') {
    if (!(spec.size > 0)) throw new Error('The cell size must be more than zero.');
    const s = spec.size;
    const R = s / Math.sqrt(3);
    const flat = spec.orientation === 'flat';
    const centres: { c: Pt; col: number; row: number }[] = [];
    if (spec.layout === 'hexagon') {
      const N = spec.radius;
      for (let r = -N; r <= N; r++)
        for (let q = -N; q <= N; q++) {
          if (Math.abs(q + r) > N) continue;
          const c: Pt = flat ? [R * 1.5 * q, R * Math.sqrt(3) * (r + q / 2)] : [R * Math.sqrt(3) * (q + r / 2), R * 1.5 * r];
          centres.push({ c, col: q, row: r });
        }
    } else {
      for (let row = 0; row < spec.rows; row++)
        for (let col = 0; col < spec.cols; col++) {
          const c: Pt = flat ? [1.5 * R * col, s * (row + (col % 2) / 2)] : [s * (col + (row % 2) / 2), 1.5 * R * row];
          centres.push({ c, col, row });
        }
    }
    for (const { c, col, row } of centres) raw.push({ points: hexPoints(c, R, flat), col, row });
    neighbour = (a, b) => (Math.abs(dist(a, b) - s) < s * 1e-6 ? 'ortho' : null);
  } else {
    const { width: w, height: h, gap } = spec;
    if (!(w > 0) || !(h > 0)) throw new Error('The cell width and height must be more than zero.');
    if (gap < 0) throw new Error('The gap cannot be less than zero.');
    for (let row = 0; row < spec.rows; row++)
      for (let col = 0; col < spec.cols; col++) {
        const x = col * (w + gap);
        const y = row * (h + gap);
        raw.push({
          points: [
            [x, y],
            [x + w, y],
            [x + w, y + h],
            [x, y + h],
          ],
          col,
          row,
        });
      }
    neighbour = () => null; // rectangle neighbours come from columns and rows below
  }

  // Centre the grid on (0, 0).
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of raw)
    for (const [x, y] of r.points) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const cells = raw.map((r, i) => ({ key: `c${i + 1}`, points: r.points.map(([x, y]) => [x - mx, y - my] as Pt) }));

  const out: GeneratedGrid = { cells, nodes: [], channels: [] };
  const { nodes: no, channels: ch } = spec;
  let channelN = 0;
  const link = (from: string, to: string, type: string | null) => out.channels.push({ key: `h${++channelN}`, type, from, to });

  // Centre nodes.
  const centreKey = new Map<number, string>();
  if (no.center)
    cells.forEach((c, i) => {
      const key = `n${out.nodes.length + 1}`;
      out.nodes.push({ key, type: no.centerType, anchor: { at: 'center', cell: c.key } });
      centreKey.set(i, key);
    });

  // Corner and edge nodes, one per shared point.
  const vertexAt = new Map<string, string>();
  const edgeAt = new Map<string, string>();
  /** Each cell's edge nodes and where they are, for routing neighbour channels through them. */
  const cellEdgeNodes = cells.map(() => [] as { key: string; p: Pt }[]);
  const edges: { a: string; b: string; key: string }[] = [];
  const edgeSeen = new Set<string>();
  cells.forEach((c, ci) => {
    const n = c.points.length;
    const vkeys = c.points.map((p) => ptKey(p));
    if (no.vertex)
      c.points.forEach((_, i) => {
        if (vertexAt.has(vkeys[i])) return;
        const key = `n${out.nodes.length + 1}`;
        out.nodes.push({ key, type: no.vertexType, anchor: { at: 'vertex', cell: c.key, index: i } });
        vertexAt.set(vkeys[i], key);
      });
    for (let i = 0; i < n; i++) {
      const a = vkeys[i];
      const b = vkeys[(i + 1) % n];
      const ek = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (edgeSeen.has(ek)) {
        const shared = edgeAt.get(ek);
        if (shared) cellEdgeNodes[ci].push({ key: shared, p: midpoint(c.points[i], c.points[(i + 1) % n]) });
        continue;
      }
      edgeSeen.add(ek);
      if (no.edge) {
        const key = `n${out.nodes.length + 1}`;
        out.nodes.push({ key, type: no.edgeType, anchor: { at: 'edge', cell: c.key, index: i } });
        edgeAt.set(ek, key);
        cellEdgeNodes[ci].push({ key, p: midpoint(c.points[i], c.points[(i + 1) % n]) });
      }
      edges.push({ a, b, key: ek });
    }
  });

  // Channels between neighbouring centres. Where edge nodes lie on the way (the edge two
  // cells share, or the facing edges across a gap), the channel runs through them:
  // centre, edge node, centre (Caleb, at the Stage 2 checkpoint), as along-edge channels do.
  const neighbours = (i: number, j: number, type: string | null) => {
    const a = centroid(cells[i].points);
    const b = centroid(cells[j].points);
    const via = new Map<string, number>();
    for (const e of [...cellEdgeNodes[i], ...cellEdgeNodes[j]])
      if (distToSegment(e.p, a, b) < SAME && dist(e.p, a) > SAME && dist(e.p, b) > SAME) via.set(e.key, dist(a, e.p));
    const path = [centreKey.get(i)!, ...[...via].sort((x, y) => x[1] - y[1]).map(([key]) => key), centreKey.get(j)!];
    for (let k = 0; k + 1 < path.length; k++) link(path[k], path[k + 1], type);
  };

  if (no.center && (ch.centers || ch.diagonal)) {
    if (spec.shape === 'rect') {
      const at = (col: number, row: number) => (col >= 0 && row >= 0 && col < spec.cols && row < spec.rows ? centreKey.get(row * spec.cols + col) : undefined);
      const index = (col: number, row: number) => row * spec.cols + col;
      for (let row = 0; row < spec.rows; row++)
        for (let col = 0; col < spec.cols; col++) {
          const here = at(col, row)!;
          if (ch.centers) {
            if (col + 1 < spec.cols) neighbours(index(col, row), index(col + 1, row), ch.centersType);
            if (row + 1 < spec.rows) neighbours(index(col, row), index(col, row + 1), ch.centersType);
          }
          if (ch.diagonal) {
            const dr = at(col + 1, row + 1);
            const dl = at(col - 1, row + 1);
            if (dr) link(here, dr, ch.diagonalType);
            if (dl) link(here, dl, ch.diagonalType);
          }
        }
    } else if (ch.centers) {
      const centres = cells.map((c) => centroid(c.points));
      for (let i = 0; i < centres.length; i++)
        for (let j = i + 1; j < centres.length; j++) if (neighbour(centres[i], centres[j])) neighbours(i, j, ch.centersType);
    }
  }

  // Channels along edges, corner to corner.
  if (ch.edges && no.vertex)
    for (const e of edges) {
      const va = vertexAt.get(e.a)!;
      const vb = vertexAt.get(e.b)!;
      const mid = edgeAt.get(e.key);
      if (mid) {
        link(va, mid, ch.edgesType);
        link(mid, vb, ch.edgesType);
      } else link(va, vb, ch.edgesType);
    }

  return out;
}

/** The size of a generated grid, for the generator's preview text. */
export function gridExtent(grid: GeneratedGrid): { w: number; h: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const c of grid.cells)
    for (const [x, y] of c.points) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  return { w: x1 - x0, h: y1 - y0 };
}

function midpoint(a: Pt, b: Pt): Pt {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}
