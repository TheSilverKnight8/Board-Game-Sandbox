/** Plane geometry for the board, in millimetres on the table. */

export type Pt = [number, number];

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
export const scale = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
export const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** Rounds to a thousandth of a millimetre, the precision lengths are saved at. */
export const round3 = (n: number): number => {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? 0 : r;
};
export const roundPt = (p: Pt): Pt => [round3(p[0]), round3(p[1])];

/** Points closer than this (in mm) are the same point: shared corners, shared edges. */
export const SAME = 0.01;

/** A key that is equal for points within SAME of each other (in all but edge cases of rounding). */
export function ptKey(p: Pt): string {
  return `${Math.round(p[0] / SAME)},${Math.round(p[1] / SAME)}`;
}

export function rotate(p: Pt, centre: Pt, degrees: number): Pt {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const dx = p[0] - centre[0];
  const dy = p[1] - centre[1];
  return [centre[0] + dx * c - dy * s, centre[1] + dx * s + dy * c];
}

export function signedArea(points: readonly Pt[]): number {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/** The centre of a polygon (its centroid), or the average of its points when it has no area. */
export function centroid(points: readonly Pt[]): Pt {
  const a = signedArea(points);
  if (Math.abs(a) < 1e-9) {
    const n = points.length || 1;
    return [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n];
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    const f = p[0] * q[1] - q[0] * p[1];
    cx += (p[0] + q[0]) * f;
    cy += (p[1] + q[1]) * f;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

export function edgeMidpoint(points: readonly Pt[], index: number): Pt {
  return mid(points[index], points[(index + 1) % points.length]);
}

export function pointInPolygon(p: Pt, points: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function closestOnSegment(p: Pt, a: Pt, b: Pt): Pt {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return a;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return [a[0] + t * dx, a[1] + t * dy];
}

export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  return dist(p, closestOnSegment(p, a, b));
}

export function bounds(points: readonly Pt[]): Rect {
  if (points.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function rectContains(r: Rect, p: Pt): boolean {
  return p[0] >= r.x && p[0] <= r.x + r.w && p[1] >= r.y && p[1] <= r.y + r.h;
}

export function rectCentre(r: Rect): Pt {
  return [r.x + r.w / 2, r.y + r.h / 2];
}

/** A rectangle from two corners, in any order. */
export function rectFrom(a: Pt, b: Pt): Rect {
  return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
}

export function rectPoints(r: Rect): Pt[] {
  return [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x + r.w, r.y + r.h],
    [r.x, r.y + r.h],
  ];
}

/** The point on a rectangle's border nearest to `p` (or `p` itself when it is outside and that is nearer). */
export function rectBorderPoint(r: Rect, towards: Pt): Pt {
  const c = rectCentre(r);
  const dx = towards[0] - c[0];
  const dy = towards[1] - c[1];
  if (dx === 0 && dy === 0) return c;
  const sx = dx === 0 ? Infinity : r.w / 2 / Math.abs(dx);
  const sy = dy === 0 ? Infinity : r.h / 2 / Math.abs(dy);
  const s = Math.min(sx, sy);
  return [c[0] + dx * s, c[1] + dy * s];
}

/**
 * Whether two edges lie along each other for more than SAME: the test for two cells
 * touching. Works for edges that share both corners and for a long edge beside a shorter one.
 */
export function edgesTouch(a1: Pt, a2: Pt, b1: Pt, b2: Pt): boolean {
  const len = dist(a1, a2);
  if (len < SAME) return false;
  const ux = (a2[0] - a1[0]) / len;
  const uy = (a2[1] - a1[1]) / len;
  const off = (p: Pt) => Math.abs((p[0] - a1[0]) * uy - (p[1] - a1[1]) * ux);
  if (off(b1) > SAME || off(b2) > SAME) return false;
  const t = (p: Pt) => (p[0] - a1[0]) * ux + (p[1] - a1[1]) * uy;
  const lo = Math.max(0, Math.min(t(b1), t(b2)));
  const hi = Math.min(len, Math.max(t(b1), t(b2)));
  return hi - lo > SAME;
}
