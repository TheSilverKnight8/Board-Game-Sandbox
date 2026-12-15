import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Image as ImageIcon, Maximize, Minus, Plus, Ruler, Shapes, Type } from 'lucide-react';
import { formatLength } from '../lib/board/units';
import type { Element, Face, Template } from '../lib/things/model';
import { useAssetVersion } from '../lib/things/assetCache';
import { drawFace } from '../lib/things/render';
import type { ThingOp } from '../lib/things/ops';
import type { PanelView } from '../lib/store';
import { cx, IconButton, Select } from '../components/ui';
import { usePanel } from './context';

/** CSS pixels per millimetre at real size (96 per inch). */
const REAL = 96 / 25.4;
const PAD = 28;
const HANDLE = 7;

type Corner = 'nw' | 'ne' | 'sw' | 'se';
type Drag =
  | { kind: 'move'; start: [number, number]; dx: number; dy: number; moved: boolean }
  | { kind: 'resize'; corner: Corner; id: string; start: [number, number]; box: { x: number; y: number; w: number; h: number }; next: { x: number; y: number; w: number; h: number } };

/** The step elements snap to while dragged: half a millimetre, or a 32nd of an inch. Option turns it off. */
const stepFor = (unit: 'cm' | 'in') => (unit === 'in' ? 25.4 / 32 : 0.5);
const snapTo = (v: number, step: number) => Math.round(v / step) * step;

function hitElement(face: Face, p: [number, number]): Element | null {
  for (let i = face.elements.length - 1; i >= 0; i--) {
    const e = face.elements[i];
    if (p[0] >= e.x && p[0] <= e.x + e.w && p[1] >= e.y && p[1] <= e.y + e.h) return e;
  }
  return null;
}

function assetMap(view: PanelView) {
  return new Map((view.things?.assets ?? []).map((a) => [a.id, { hash: a.hash }]));
}

/**
 * The component editor (SPEC: a visual designer for cards, tiles, pieces and player mats;
 * templates define layouts, with fields bound to data). It shows one face of a template
 * at its real proportions, filled with a component's data, and places text, images and
 * shapes on it. What is selected shows in the properties panel.
 */
export function Designer() {
  const { view, dispatch } = usePanel();
  const things = view.things;
  if (!view.open || !things) return <p className="p-3 text-sm text-muted">No project is open.</p>;
  if (things.templates.length === 0)
    return (
      <div className="space-y-2 p-3 text-sm">
        <p className="text-muted">No templates yet. A template sets a component’s kind, size, faces and fields; each card, piece, token, die or tile is then a row of its data table.</p>
        <div className="flex flex-wrap gap-1.5">
          {things.kinds.map((k) => (
            <button key={k.id} type="button" className="rounded-lg border border-line px-2.5 py-1 hover:bg-raised" onClick={() => dispatch({ type: 'edit', op: { op: 'add-template', kind: k.id } })}>
              New {k.name.toLowerCase()} template
            </button>
          ))}
        </div>
      </div>
    );
  const template = things.templates.find((t) => t.id === view.designer.template) ?? things.templates[0];
  return <DesignerFor key={template.id} template={template} />;
}

function DesignerFor({ template }: { template: Template }) {
  const { view, dispatch } = usePanel();
  const things = view.things!;
  const face = template.faces.find((f) => f.name === view.designer.face) ?? template.faces[0];
  const component = template.components.find((c) => c.id === view.designer.preview) ?? null;
  const sel = view.selection?.kind === 'elements' && view.selection.template === template.id && view.selection.face === face.name ? view.selection.ids : [];
  const seatColor = things.players.seats[0]?.color ?? null;
  const assets = useMemo(() => assetMap(view), [view]);
  const version = useAssetVersion();

  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;

  useLayoutEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const fitZoom = Math.max(0.2, Math.min((size.w - PAD * 2) / template.size.w, (size.h - PAD * 2) / template.size.h));
  const z = zoom === 'fit' ? fitZoom : zoom;
  const ox = Math.round((size.w - template.size.w * z) / 2);
  const oy = Math.round((size.h - template.size.h * z) / 2);
  const toMm = (lx: number, ly: number): [number, number] => [(lx - ox) / z, (ly - oy) / z];

  /** The face as it is drawn now: with a drag in progress applied. */
  const shown: Face = useMemo(() => {
    if (!drag) return face;
    const ids = new Set(sel);
    if (drag.kind === 'move') return { ...face, elements: face.elements.map((e) => (ids.has(e.id) ? { ...e, x: e.x + drag.dx, y: e.y + drag.dy } : e)) };
    return { ...face, elements: face.elements.map((e) => (e.id === drag.id ? { ...e, ...drag.next } : e)) };
  }, [face, drag, sel]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || size.w === 0) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(size.w * dpr);
    c.height = Math.round(size.h * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    // A light grid in the project's unit behind the face.
    const step = view.unit === 'in' ? 25.4 / 4 : 5;
    if (step * z >= 8) {
      ctx.strokeStyle = 'rgba(0, 38, 87, 0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = ox % (step * z); x < size.w; x += step * z) {
        ctx.moveTo(Math.round(x) + 0.5, 0);
        ctx.lineTo(Math.round(x) + 0.5, size.h);
      }
      for (let y = oy % (step * z); y < size.h; y += step * z) {
        ctx.moveTo(0, Math.round(y) + 0.5);
        ctx.lineTo(size.w, Math.round(y) + 0.5);
      }
      ctx.stroke();
    }
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(z, z);
    ctx.shadowColor = 'rgba(0, 38, 87, 0.18)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(0, 0, template.size.w, template.size.h);
    ctx.shadowColor = 'transparent';
    drawFace(ctx, { template, face: shown, component, seatColor, assets });
    ctx.restore();
    // The template's box, and the selection with its handles.
    ctx.strokeStyle = 'rgba(0, 38, 87, 0.25)';
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(ox - 0.5, oy - 0.5, template.size.w * z + 1, template.size.h * z + 1);
    ctx.setLineDash([]);
    for (const e of shown.elements) {
      if (!sel.includes(e.id)) continue;
      const r = { x: ox + e.x * z, y: oy + e.y * z, w: e.w * z, h: e.h * z };
      ctx.strokeStyle = '#fc3f3f';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      if (sel.length === 1) {
        ctx.fillStyle = '#ffffff';
        for (const [hx, hy] of [
          [r.x, r.y],
          [r.x + r.w, r.y],
          [r.x, r.y + r.h],
          [r.x + r.w, r.y + r.h],
        ]) {
          ctx.fillRect(hx - HANDLE / 2, hy - HANDLE / 2, HANDLE, HANDLE);
          ctx.strokeRect(hx - HANDLE / 2, hy - HANDLE / 2, HANDLE, HANDLE);
        }
      }
    }
  }, [size, z, ox, oy, template, shown, component, seatColor, assets, sel, version, view.unit]);

  const op = (o: ThingOp) => dispatch({ type: 'edit', op: o });
  const selectEls = (ids: string[]) => dispatch({ type: 'select', selection: ids.length ? { kind: 'elements', template: template.id, face: face.name, ids } : { kind: 'thing', id: template.id } });
  const step = stepFor(view.unit);

  const handleAt = (lx: number, ly: number): Corner | null => {
    if (sel.length !== 1) return null;
    const e = face.elements.find((x) => x.id === sel[0]);
    if (!e) return null;
    const corners: [Corner, number, number][] = [
      ['nw', e.x, e.y],
      ['ne', e.x + e.w, e.y],
      ['sw', e.x, e.y + e.h],
      ['se', e.x + e.w, e.y + e.h],
    ];
    for (const [c, x, y] of corners) if (Math.abs(ox + x * z - lx) <= HANDLE && Math.abs(oy + y * z - ly) <= HANDLE) return c;
    return null;
  };

  const local = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as [number, number];
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    box.current!.focus();
    const [lx, ly] = local(e);
    const p = toMm(lx, ly);
    const corner = handleAt(lx, ly);
    try {
      box.current!.setPointerCapture(e.pointerId);
    } catch {
      // A pointer that is already gone cannot be captured; the drag still works without it.
    }
    if (corner) {
      const el = face.elements.find((x) => x.id === sel[0])!;
      const b = { x: el.x, y: el.y, w: el.w, h: el.h };
      setDrag({ kind: 'resize', corner, id: el.id, start: p, box: b, next: b });
      return;
    }
    const hit = hitElement(face, p);
    if (!hit) {
      selectEls([]);
      setDrag(null);
      return;
    }
    if (e.shiftKey) {
      selectEls(sel.includes(hit.id) ? sel.filter((x) => x !== hit.id) : [...sel, hit.id]);
      return;
    }
    if (!sel.includes(hit.id)) selectEls([hit.id]);
    setDrag({ kind: 'move', start: p, dx: 0, dy: 0, moved: false });
  };

  const advance = (d: Drag, p: [number, number], free: boolean): Drag => {
    const s = (v: number) => (free ? v : snapTo(v, step));
    if (d.kind === 'move') {
      const dx = s(p[0] - d.start[0]);
      const dy = s(p[1] - d.start[1]);
      return { ...d, dx, dy, moved: d.moved || dx !== 0 || dy !== 0 };
    }
    const b = d.box;
    let { x, y } = b;
    let x2 = b.x + b.w;
    let y2 = b.y + b.h;
    const px = s(p[0]);
    const py = s(p[1]);
    if (d.corner === 'nw' || d.corner === 'sw') x = Math.min(px, x2 - 1);
    else x2 = Math.max(px, x + 1);
    if (d.corner === 'nw' || d.corner === 'ne') y = Math.min(py, y2 - 1);
    else y2 = Math.max(py, y + 1);
    return { ...d, next: { x, y, w: x2 - x, h: y2 - y } };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const [lx, ly] = local(e);
    setDrag(advance(d, toMm(lx, ly), e.altKey));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d0 = dragRef.current;
    if (!d0) return;
    const [lx, ly] = local(e);
    const d = advance(d0, toMm(lx, ly), e.altKey);
    setDrag(null);
    if (d.kind === 'move' && d.moved) op({ op: 'move-elements', template: template.id, face: face.name, ids: sel, dx: d.dx, dy: d.dy });
    if (d.kind === 'resize' && (d.next.x !== d.box.x || d.next.y !== d.box.y || d.next.w !== d.box.w || d.next.h !== d.box.h)) op({ op: 'set-elements', template: template.id, face: face.name, ids: [d.id], patch: d.next });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement) !== box.current) return;
    const cmd = e.metaKey || e.ctrlKey;
    if (!sel.length) return;
    let handled = true;
    if (e.key === 'Backspace' || e.key === 'Delete') op({ op: 'delete-elements', template: template.id, face: face.name, ids: sel });
    else if (cmd && e.key.toLowerCase() === 'd') op({ op: 'duplicate-elements', template: template.id, face: face.name, ids: sel, dx: step * 4, dy: step * 4 });
    else if (e.key === 'Escape') selectEls([]);
    else if (e.key.startsWith('Arrow') && !cmd) {
      const s = step * (e.shiftKey ? 10 : 1);
      const [dx, dy] = e.key === 'ArrowLeft' ? [-s, 0] : e.key === 'ArrowRight' ? [s, 0] : e.key === 'ArrowUp' ? [0, -s] : [0, s];
      op({ op: 'move-elements', template: template.id, face: face.name, ids: sel, dx, dy });
    } else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const add = (type: Element['type']) => op({ op: 'add-element', template: template.id, face: face.name, type });
  const fmt = (mm: number) => formatLength(mm, view.unit);

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="designer">
      <div className="chrome flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-2 py-1.5">
        <Select aria-label="Template" value={template.id} onChange={(e) => dispatch({ type: 'designer', template: e.target.value })} className="h-7 rounded-md py-0 text-[0.8125rem]" wrapperClassName="w-44">
          {things.templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
        <div className="flex items-center gap-0.5 rounded-lg bg-raised p-0.5" role="tablist" aria-label="Faces">
          {template.faces.map((f) => (
            <button
              key={f.name}
              type="button"
              role="tab"
              aria-selected={f.name === face.name}
              onClick={() => dispatch({ type: 'designer', face: f.name })}
              className={cx('h-6 rounded-md px-2 text-[0.8125rem]', f.name === face.name ? 'bg-surface shadow-sm' : 'text-muted hover:text-ink')}
            >
              {f.name}
            </button>
          ))}
          <button type="button" title="Add a face" aria-label="Add a face" onClick={() => op({ op: 'add-face', template: template.id })} className="flex size-6 items-center justify-center rounded-md text-muted hover:text-ink">
            <Plus className="size-3.5" />
          </button>
        </div>
        <Select
          aria-label="Preview with"
          value={component?.id ?? ''}
          onChange={(e) => dispatch({ type: 'designer', preview: e.target.value || null })}
          className="h-7 rounded-md py-0 text-[0.8125rem]"
          wrapperClassName="w-40"
          title="Whose data fills the fields"
        >
          <option value="">Field names</option>
          {template.components.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name || c.id}
            </option>
          ))}
        </Select>
        <div className="mx-1 h-5 w-px bg-line" />
        <button type="button" onClick={() => add('text')} className="flex h-7 items-center gap-1 rounded-md px-2 text-[0.8125rem] hover:bg-raised" title="Add text" aria-label="Add text">
          <Type className="size-3.5" /> Text
        </button>
        <button type="button" onClick={() => add('image')} className="flex h-7 items-center gap-1 rounded-md px-2 text-[0.8125rem] hover:bg-raised" title="Add an image" aria-label="Add an image">
          <ImageIcon className="size-3.5" /> Image
        </button>
        <button type="button" onClick={() => add('shape')} className="flex h-7 items-center gap-1 rounded-md px-2 text-[0.8125rem] hover:bg-raised" title="Add a shape" aria-label="Add a shape">
          <Shapes className="size-3.5" /> Shape
        </button>
        <div className="flex-1" />
        <span className="text-[0.75rem] text-muted tabular-nums" title="The template's physical size">
          {fmt(template.size.w)} × {fmt(template.size.h)}
        </span>
        <IconButton label="Zoom out" className="size-7" onClick={() => setZoom(Math.max(0.5, z / 1.25))}>
          <Minus className="size-3.5" />
        </IconButton>
        <span className="w-11 text-center text-[0.75rem] tabular-nums text-muted">{Math.round((z / REAL) * 100)}%</span>
        <IconButton label="Zoom in" className="size-7" onClick={() => setZoom(Math.min(60, z * 1.25))}>
          <Plus className="size-3.5" />
        </IconButton>
        <IconButton label="Real size" className="size-7" onClick={() => setZoom(REAL)}>
          <Ruler className="size-3.5" />
        </IconButton>
        <IconButton label="Fit" className="size-7" onClick={() => setZoom('fit')}>
          <Maximize className="size-3.5" />
        </IconButton>
      </div>
      <div
        ref={box}
        tabIndex={0}
        data-own-keys
        data-testid="designer-canvas"
        className="relative min-h-0 flex-1 overflow-hidden bg-bg outline-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDrag(null)}
        onKeyDown={onKeyDown}
        onWheel={(e) => {
          if (!e.ctrlKey && !e.metaKey) return;
          setZoom(Math.min(60, Math.max(0.5, z * Math.exp(-Math.max(-30, Math.min(30, e.deltaY)) / 200))));
        }}
      >
        <canvas ref={canvas} className="absolute inset-0 size-full" />
        {face.elements.length === 0 && (
          <p className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-[0.75rem] text-muted">With no text, images or shapes, this face shows a placeholder: its colour and the component’s name.</p>
        )}
      </div>
    </div>
  );
}
