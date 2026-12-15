import { assetFont, assetImage } from './assetCache';
import { NO_SEAT_COLOR, SEAT_FILL, type Component, type Face, type Fill, type Shape, type Template, type TextElement } from './model';

/**
 * Draws a face of a template, for a component, on a canvas: the component editor, the
 * data table's previews and the board all draw with this. Coordinates are millimetres
 * from the face's top left corner; the caller sets the canvas's transform. A face with no
 * elements is drawn as a placeholder (SPEC: a coloured shape with the component's name).
 */

export interface FaceInput {
  template: Template;
  face: Face;
  component: Component | null;
  /** The colour of the seat that owns the thing, for `seat` colours; null when no seat does. */
  seatColor: string | null;
  /** The project's assets by ID, with the hash of their bytes. */
  assets: ReadonlyMap<string, { hash: string }>;
}

export const PT_TO_MM = 25.4 / 72;
const APP_FONT = '"Archivo Variable", ui-sans-serif, system-ui, sans-serif';
const INK = '#002657';

export function shapePath(shape: Shape, x: number, y: number, w: number, h: number, corner = 0): Path2D {
  const p = new Path2D();
  if (shape === 'ellipse') p.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (shape === 'hex') {
    p.moveTo(x, y + h / 2);
    p.lineTo(x + w / 4, y);
    p.lineTo(x + (3 * w) / 4, y);
    p.lineTo(x + w, y + h / 2);
    p.lineTo(x + (3 * w) / 4, y + h);
    p.lineTo(x + w / 4, y + h);
    p.closePath();
  } else {
    const r = Math.max(0, Math.min(corner, w / 2, h / 2));
    if (r > 0) p.roundRect(x, y, w, h, r);
    else p.rect(x, y, w, h);
  }
  return p;
}

export function resolveFill(fill: Fill, seatColor: string | null, fallback: string | null): string | null {
  if (fill === SEAT_FILL) return seatColor ?? NO_SEAT_COLOR;
  return fill ?? fallback;
}

/** Text with its placeholders filled: {name}, {id}, {face}, {copies}, {tags}, {visibility} and field keys. */
export function fillText(text: string, template: Template, face: Face, component: Component | null): string {
  return text.replace(/\{([a-z][a-z0-9_]*)\}/g, (whole, key: string) => {
    if (key === 'face') return face.name;
    if (!component) {
      if (key === 'name') return template.name;
      const field = template.fields.find((f) => f.key === key);
      return field ? `[${field.name}]` : whole;
    }
    if (key === 'name') return component.name;
    if (key === 'id') return component.id;
    if (key === 'copies') return String(component.copies);
    if (key === 'tags') return component.tags.join(' ');
    if (key === 'visibility') return component.visibility ?? template.visibility;
    if (key in component.values) return component.values[key];
    return template.fields.some((f) => f.key === key) ? '' : whole;
  });
}

/** A light colour or a dark one, whichever reads on a background. */
export function inkOn(bg: string): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(bg);
  if (!m) return INK;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16) / 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum < 0.5 ? '#faeeda' : INK;
}

/** The scale the canvas draws at, in device pixels per millimetre. */
function scaleOf(ctx: CanvasRenderingContext2D): number {
  const m = ctx.getTransform();
  return Math.hypot(m.a, m.b) || 1;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      const next = line + w;
      if (line.trim() !== '' && ctx.measureText(next).width > width) {
        out.push(line.trimEnd());
        line = w.trimStart();
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

/**
 * Draws text in a box, wrapped to its width and centred down its height. It is drawn at
 * the device's own scale, so small type stays sharp and no browser rounds its size up.
 */
export function drawText(ctx: CanvasRenderingContext2D, text: string, box: { x: number; y: number; w: number; h: number }, opts: { sizeMm: number; color: string; align: 'left' | 'center' | 'right'; bold: boolean; family: string | null }) {
  const s = scaleOf(ctx);
  ctx.save();
  ctx.scale(1 / s, 1 / s);
  const px = opts.sizeMm * s;
  ctx.font = `${opts.bold ? '700 ' : ''}${px}px ${opts.family ? `"${opts.family}", ` : ''}${APP_FONT}`;
  ctx.fillStyle = opts.color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = opts.align;
  const lines = wrap(ctx, text, box.w * s);
  const lh = px * 1.2;
  const top = (box.y + box.h / 2) * s - ((lines.length - 1) * lh) / 2;
  const x = opts.align === 'left' ? box.x * s : opts.align === 'right' ? (box.x + box.w) * s : (box.x + box.w / 2) * s;
  lines.forEach((l, i) => ctx.fillText(l, x, top + i * lh));
  ctx.restore();
}

function drawTextElement(ctx: CanvasRenderingContext2D, e: TextElement, d: FaceInput) {
  const family = e.font ? assetFont(e.font, d.assets.get(e.font)?.hash) : null;
  drawText(ctx, fillText(e.text, d.template, d.face, d.component), e, { sizeMm: e.size * PT_TO_MM, color: e.color, align: e.align, bold: e.bold, family });
}

function drawMissingImage(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.fillStyle = 'rgba(0, 38, 87, 0.06)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(0, 38, 87, 0.35)';
  ctx.lineWidth = 0.25;
  ctx.setLineDash([1, 1]);
  ctx.strokeRect(x, y, w, h);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y + h);
  ctx.moveTo(x + w, y);
  ctx.lineTo(x, y + h);
  ctx.stroke();
  ctx.restore();
}

/** Draws an image asset fitted in a box: all of it (contain) or filling the box (cover). */
export function drawImageFit(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number, fit: 'contain' | 'cover') {
  const iw = img.naturalWidth || w;
  const ih = img.naturalHeight || h;
  const k = fit === 'contain' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
  const dw = iw * k;
  const dh = ih * k;
  ctx.save();
  if (fit === 'cover') {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
  }
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}

/** Draws a whole face at the canvas's current transform (one unit is one millimetre). */
export function drawFace(ctx: CanvasRenderingContext2D, d: FaceInput) {
  const { template: t, face } = d;
  const { w, h } = t.size;
  const outline = shapePath(t.shape, 0, 0, w, h, t.corner);
  const bg = resolveFill(face.background, d.seatColor, t.color) ?? t.color;
  ctx.save();
  ctx.clip(outline);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  if (face.elements.length === 0) {
    // A placeholder: the component's name on its colour, and which face it is.
    const name = d.component?.name || d.component?.id || t.name;
    const size = Math.max(1.6, Math.min(w / Math.max(4, name.length * 0.62), h / 4, 6));
    const ink = inkOn(bg);
    drawText(ctx, name, { x: w * 0.08, y: 0, w: w * 0.84, h: t.faces.length > 1 ? h * 0.85 : h }, { sizeMm: size, color: ink, align: 'center', bold: true, family: null });
    if (t.faces.length > 1) drawText(ctx, face.name, { x: 0, y: h * 0.72, w, h: h * 0.2 }, { sizeMm: Math.max(1.2, size * 0.55), color: ink, align: 'center', bold: false, family: null });
  }
  for (const e of face.elements) {
    if (e.type === 'text') drawTextElement(ctx, e, d);
    else if (e.type === 'image') {
      const asset = e.field ? (d.component?.values[e.field] ?? '') : e.asset;
      const img = asset ? assetImage(asset, d.assets.get(asset)?.hash) : null;
      if (img) drawImageFit(ctx, img, e.x, e.y, e.w, e.h, e.fit);
      else drawMissingImage(ctx, e.x, e.y, e.w, e.h);
    } else {
      const path = shapePath(e.shape, e.x, e.y, e.w, e.h, e.corner);
      const fill = resolveFill(e.fill, d.seatColor, null);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill(path);
      }
      if (e.stroke && e.strokeWidth > 0) {
        ctx.strokeStyle = e.stroke;
        ctx.lineWidth = e.strokeWidth;
        ctx.stroke(path);
      }
    }
  }
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = 'rgba(0, 38, 87, 0.45)';
  ctx.lineWidth = 0.3;
  ctx.stroke(outline);
  ctx.restore();
}

// ---------------------------------------------------------------------------------
// Faces drawn once and kept, for the board, where many things are drawn at once.

const bitmaps = new WeakMap<Template, Map<string, HTMLCanvasElement>>();

/**
 * A face drawn into a canvas of its own at about `pxPerMm` (rounded to a power of two,
 * at most 4096 pixels a side), kept until the template changes.
 */
export function faceBitmap(d: FaceInput, pxPerMm: number, version: number): HTMLCanvasElement {
  const bucket = Math.pow(2, Math.ceil(Math.log2(Math.max(0.5, pxPerMm))));
  const scale = Math.min(bucket, 4096 / Math.max(d.template.size.w, d.template.size.h));
  // Templates are never changed in place: an edit makes a new one, so the key need not hold the component's data.
  const key = `${d.component?.id ?? ''}|${d.face.name}|${d.seatColor ?? ''}|${scale}|${version}`;
  let byKey = bitmaps.get(d.template);
  if (!byKey) bitmaps.set(d.template, (byKey = new Map()));
  const got = byKey.get(key);
  if (got) return got;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(d.template.size.w * scale));
  c.height = Math.max(1, Math.ceil(d.template.size.h * scale));
  const ctx = c.getContext('2d')!;
  ctx.scale(scale, scale);
  drawFace(ctx, d);
  if (byKey.size > 400) byKey.clear();
  byKey.set(key, c);
  return c;
}
