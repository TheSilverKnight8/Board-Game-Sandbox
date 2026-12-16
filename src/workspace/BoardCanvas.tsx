import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { promptText } from '../components/dialogs';
import { cx } from '../components/ui';
import { edit, openGenerator, selectionFor } from '../lib/boardActions';
import { bounds, dist, rectFrom, rectPoints, type Pt, type Rect } from '../lib/board/geometry';
import { indexOf, nodePos, parseSeatCopyId, seatCopyAt, type BoardDoc } from '../lib/board/model';
import { applyOp } from '../lib/board/ops';
import { formatLength } from '../lib/board/units';
import { editor, setThingDrop, useEditor, type Tool } from '../lib/editorState';
import { app, log, selectedIds, useApp } from '../lib/store';
import { useAssetVersion } from '../lib/things/assetCache';
import type { ThingsContext } from './canvas/things';
import { FONT, drawBoard, drawGrid, readPalette, type Overlay } from './canvas/draw';
import { endAt, hitTest, nodeSpot, snapPoint, snapToGrid, toScreen, toTable, zoneHandles, type Handle, type Xf } from './canvas/hit';
import { Toolbar } from './canvas/Toolbar';
import { playHit, playSource } from './canvas/play';
import { PlayBar, PlayCover } from './PlayBar';
import { stateFor } from '../lib/engine/view';
import { nodeOf, placeFor } from '../lib/engine/world';
import { isRef, parsePlace } from '../lib/engine/types';
import { playPick, playRequest, setInspect } from '../lib/play/session';
import { thingAt } from '../lib/play/view';

export interface Insets {
  left: number;
  right: number;
  bottom: number;
}

/** The view: the table point in the middle of the visible area, and points per millimetre. */
interface View {
  cx: number;
  cy: number;
  zoom: number;
}

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 40;
/** The zoom shown as 100%: two points per millimetre. */
const BASE_ZOOM = 2;
const EMPTY_VIEW: View = { cx: 200, cy: 140, zoom: BASE_ZOOM };
/** The height the toolbar and its hint take at the top of the canvas. */
const TOP = 112;

type Interaction =
  | { kind: 'pan'; startS: Pt; start: View }
  | { kind: 'marquee'; a: Pt; b: Pt; add: boolean; zone?: string }
  | { kind: 'move'; ids: string[]; startT: Pt; d: Pt; moved: boolean; startS: Pt; pick?: string }
  | { kind: 'zone'; a: Pt; b: Pt }
  | { kind: 'resize'; id: string; handle: Handle; start: Rect; r: Rect }
  | { kind: 'press-cell'; startS: Pt }
  | { kind: 'cell-rect'; a: Pt; b: Pt }
  | { kind: 'link'; from: string; fromS: Pt; toS: Pt; target: string | null }
  /** In a playtest: a thing (by its index; -1 for one from a bag) or a resource chip picked up from a place. */
  | { kind: 'play-drag'; from: PlaySpot; index: number; resource: string | null; label: string; startS: Pt; s: Pt; moved: boolean; target: PlaySpot | null }
  | null;

/** A node on the board, and the seat whose copy of it it is (null in a shared zone). */
type PlaySpot = { node: string; seat: number | null };

let measureCtx: CanvasRenderingContext2D | null = null;
function measure(text: string): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * 7;
  measureCtx.font = FONT;
  return measureCtx.measureText(text).width;
}

/** For the automated tests: where a table point is on the screen (page coordinates). */
export const canvasProbe = { toPage: (p: Pt): Pt => p };

function zoneOfSelection(doc: BoardDoc | null, ids: string[]): string | null {
  if (!doc) return null;
  const index = indexOf(doc);
  for (const id of ids) {
    const e = index.entities.get(id);
    if (e) return e.zone.id;
  }
  return doc.zones.length === 1 ? doc.zones[0].id : null;
}

function inputFocused() {
  const el = document.activeElement as HTMLElement | null;
  // A panel that handles its own keys (the component editor's canvas) keeps them from the board.
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable || !!el.closest('[data-own-keys]'));
}

const dialogOpen = () => !!document.querySelector('[role="dialog"]');

/**
 * The board canvas (SPEC: the board canvas sits in the back as the main window; board
 * editor: draw cells, place nodes on them, draw channels, assign types, with grid
 * generators and snapping). All zones lie on one table at their physical size (Caleb).
 *
 * Two-finger scrolling pans; pinching or Cmd+scrolling zooms; Space+drag pans with a mouse.
 */
export function BoardCanvas({ insets }: { insets: Insets }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const board = useApp((s) => s.board);
  const selection = useApp((s) => s.selection);
  const unit = useApp((s) => s.project?.manifest.unit ?? 'cm');
  const step = useApp((s) => s.project?.manifest.snap ?? 5);
  const ed = useEditor((e) => e);
  const players = useApp((s) => s.project?.manifest.players ?? null);
  const play = useApp((s) => s.play);
  const assetVersion = useAssetVersion();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>(EMPTY_VIEW);
  const [act, setActState] = useState<Interaction>(null);
  // The interaction as of the latest pointer event, which can be ahead of the last render:
  // a release that comes before the last move is drawn must still see that move.
  const actRef = useRef<Interaction>(null);
  const setAct = useCallback((next: Interaction) => {
    actRef.current = next;
    setActState(next);
  }, []);
  const [poly, setPoly] = useState<Pt[]>([]);
  const [cursorS, setCursorS] = useState<Pt | null>(null);
  const [space, setSpace] = useState(false);
  const [alt, setAlt] = useState(false);
  const viewRef = useRef(view);
  viewRef.current = view;

  const selected = useMemo(() => new Set(selectedIds(selection)), [selection]);
  const snapOn = ed.snap && !alt;

  // The middle of the part of the canvas that panels and the toolbar leave clear.
  const centre = useCallback((): Pt => [insets.left + (size.w - insets.left - insets.right) / 2, (TOP + size.h - insets.bottom) / 2], [insets, size]);
  const clear = useCallback(() => ({ w: size.w - insets.left - insets.right - 80, h: size.h - insets.bottom - TOP - 40 }), [insets, size]);
  const xfOf = useCallback(
    (v: View): Xf => {
      const c = centre();
      return { ox: c[0] - v.cx * v.zoom, oy: c[1] - v.cy * v.zoom, zoom: v.zoom };
    },
    [centre],
  );
  const xf = useMemo(() => xfOf(view), [xfOf, view]);
  const xfRef = useRef(xf);
  xfRef.current = xf;
  canvasProbe.toPage = (p: Pt) => {
    const r = canvasRef.current?.getBoundingClientRect();
    const s = toScreen(xfRef.current, p);
    return [s[0] + (r?.left ?? 0), s[1] + (r?.top ?? 0)];
  };

  // ---- Fitting and showing ------------------------------------------------------
  const fitTo = useCallback(
    (r: Rect | null) => {
      if (!r || size.w === 0) return setView(EMPTY_VIEW);
      const c = clear();
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min(c.w / Math.max(r.w, 1), c.h / Math.max(r.h, 1))));
      setView({ cx: r.x + r.w / 2, cy: r.y + r.h / 2, zoom });
    },
    [size, clear],
  );
  const boardBounds = useCallback((doc: BoardDoc | null): Rect | null => {
    if (!doc || doc.zones.length === 0) return null;
    return bounds(doc.zones.flatMap((z) => rectPoints(z.rect)));
  }, []);

  const lastFit = useRef(-1);
  useEffect(() => {
    if (size.w === 0 || lastFit.current === ed.fitRequest) return;
    lastFit.current = ed.fitRequest;
    fitTo(boardBounds(app.get().board));
  }, [ed.fitRequest, size.w, fitTo, boardBounds]);

  useEffect(() => {
    const req = ed.showRequest;
    const doc = app.get().board;
    if (!req || !doc) return;
    const index = indexOf(doc);
    const pts: Pt[] = [];
    for (const id of req.ids) {
      const e = index.entities.get(id);
      if (!e) continue;
      if (e.kind === 'zone') pts.push(...rectPoints(e.zone.rect));
      else if (e.kind === 'cell') pts.push(...e.cell.points);
      else if (e.kind === 'node') pts.push(nodePos(e.zone, e.node));
    }
    if (pts.length === 0) return;
    const r = bounds(pts);
    const v = viewRef.current;
    const c = clear();
    const vw = c.w / v.zoom;
    const vh = c.h / v.zoom;
    // Left where it is when it is already in view.
    if (Math.abs(r.x + r.w / 2 - v.cx) + r.w / 2 <= vw / 2 && Math.abs(r.y + r.h / 2 - v.cy) + r.h / 2 <= vh / 2) return;
    if (r.w > vw || r.h > vh) fitTo(r);
    else setView({ ...v, cx: r.x + r.w / 2, cy: r.y + r.h / 2 });
  }, [ed.showRequest]);

  // ---- Size ---------------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current!;
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  // ---- What is shown while dragging -----------------------------------------------
  const shownDoc = useMemo(() => {
    if (!board) return null;
    try {
      if (act?.kind === 'move' && act.moved && (act.d[0] || act.d[1])) return applyOp(board, { op: 'move', ids: act.ids, dx: act.d[0], dy: act.d[1] }).doc;
      if (act?.kind === 'resize') return applyOp(board, { op: 'set-zone', id: act.id, rect: { ...act.r } }).doc;
    } catch {
      /* show the board as it is */
    }
    return board;
  }, [board, act]);

  const placingLayout = ed.placing && board ? board.layouts.find((l) => l.id === ed.placing!.layout) ?? null : null;

  // ---- A playtest -------------------------------------------------------------------
  // The board shows the design as it was when the playtest started, holding what the viewer sees.
  const playState = useMemo(() => (play ? stateFor(play.world, play.game, play.viewer) : null), [play?.world, play?.game, play?.viewer]);
  const source = useMemo(() => (play && playState ? playSource(play.world, playState, play.viewer) : undefined), [play?.world, playState, play?.viewer]);
  const playPlayers = useMemo(() => (play ? { ...play.world.players, max: play.game.seats } : null), [play?.world, play?.game.seats]);
  const drawn = play ? play.world.doc : shownDoc;
  const spotOf = (place: string | undefined): PlaySpot | null => {
    if (!place) return null;
    const { node, seat } = parsePlace(place);
    return { node, seat: seat ?? (play && nodeOf(play.world, place)?.perSeat ? 1 : null) };
  };
  const inspected: PlaySpot | null = !play?.inspect ? null : play.inspect.kind === 'place' ? spotOf(play.inspect.place) : spotOf(playState?.where[play.inspect.id]);
  // The rules' question: where its choices are on the board, as the viewer sees it (Caleb: the choices marked on the board).
  const choices = useMemo((): { node: string; seat: number | null; index: number | null; picked: boolean; option: number }[] => {
    const ask = play?.game.pending?.ask;
    if (!play || !ask || !playState) return [];
    return ask.options.flatMap((o, option): { node: string; seat: number | null; index: number | null; picked: boolean; option: number }[] => {
      const picked = play.picks.includes(option);
      if (!isRef(o)) return [];
      if (o.r === 'node') {
        const sp = spotOf(o.place);
        return sp ? [{ ...sp, index: null, picked, option }] : [];
      }
      if (o.r === 'thing') {
        const place = playState.where[o.id];
        const sp = spotOf(place);
        return sp ? [{ ...sp, index: playState.places[place]?.indexOf(o.id) ?? null, picked, option }] : [];
      }
      return [];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play?.game, play?.picks, playState]);

  // The page point a component dragged from the project tree is at, in the canvas.
  const dragS = useMemo((): Pt | null => {
    if (!ed.thingDrag) return null;
    const r = canvasRef.current?.getBoundingClientRect();
    return r ? [ed.thingDrag.x - r.left, ed.thingDrag.y - r.top] : null;
  }, [ed.thingDrag]);

  const overlay: Overlay = useMemo(() => {
    const cursorT = cursorS ? toTable(xf, cursorS) : null;
    if (play) return { selected: new Set<string>(), hover: null, play: { inspected, target: act?.kind === 'play-drag' && act.moved ? act.target : null, choices } };
    const ov: Overlay = { selected, hover: null };
    if (!board) return ov;
    if (!act && cursorS) {
      const h = hitTest(board, xf, cursorS, measure, players);
      ov.hover = h ? h.id : null;
    }
    if (dragS) {
      const h = hitTest(board, xf, dragS, measure, players);
      ov.dropOn = h?.kind === 'node' ? h.id : null;
    }
    if (placingLayout && cursorT) ov.ghost = { layout: placingLayout, at: snapOn ? snapToGrid(cursorT, step) : cursorT, degrees: ed.placing!.degrees };
    if (act?.kind === 'marquee') ov.rect = { a: act.a, b: act.b, space: 'screen', style: 'select' };
    if (act?.kind === 'zone') ov.rect = { a: act.a, b: act.b, space: 'table', style: 'zone' };
    if (act?.kind === 'cell-rect') ov.rect = { a: act.a, b: act.b, space: 'table', style: 'cell' };
    if (act?.kind === 'link') {
      ov.link = { from: act.fromS, to: act.toS, target: act.target };
      ov.hover = act.target;
    }
    if (ed.tool === 'cell' && !ed.placing && cursorT && act?.kind !== 'cell-rect') {
      const sp = snapPoint(board, xf, cursorT, step, snapOn, poly.slice(0, 1));
      ov.marker = { p: sp.p, kind: sp.kind };
      if (poly.length) ov.drawing = { points: poly, closed: false, cursor: sp.p };
    }
    if (ed.tool === 'node' && !ed.placing && cursorT && !act) {
      const spot = nodeSpot(board, xf, cursorT, step, snapOn);
      ov.marker = { p: spot.pos, kind: spot.label };
    }
    return ov;
  }, [board, act, cursorS, xf, selected, ed.tool, ed.placing, placingLayout, poly, step, snapOn, players, dragS, play, inspected?.node, inspected?.seat, choices]);

  const things: ThingsContext | null = useMemo(() => {
    const doc = drawn;
    const who = playPlayers ?? players;
    if (!doc || !who) return null;
    return { players: who, assets: new Map(doc.assets.map((a) => [a.id, { hash: a.hash }])), version: assetVersion, dpr: window.devicePixelRatio || 1, play: source };
  }, [drawn, players, playPlayers, source, assetVersion]);

  // A component dropped from the project tree starts the game on the node it lands on.
  useEffect(() => {
    setThingDrop((component, clientX, clientY) => {
      const doc = app.get().board;
      const r = canvasRef.current?.getBoundingClientRect();
      if (!doc || !r) return false;
      const s: Pt = [clientX - r.left, clientY - r.top];
      if (s[0] < 0 || s[1] < 0 || s[0] > r.width || s[1] > r.height) return false;
      const h = hitTest(doc, xfRef.current, s, measure, app.get().project?.manifest.players ?? null);
      if (h?.kind !== 'node') {
        log('info', 'Drop a component on a node to start the game there.');
        return false;
      }
      const ok = edit({ op: 'add-start', node: h.id, thing: { component, copies: 1, face: null, owner: null } });
      if (ok) app.set({ selection: selectionFor([h.id]) });
      return ok;
    });
    return () => setThingDrop(null);
  }, []);

  // ---- Drawing --------------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current!;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx || size.w === 0) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pal = readPalette();
    ctx.fillStyle = pal.table;
    ctx.fillRect(0, 0, size.w, size.h);
    drawGrid(ctx, xf, size.w, size.h, unit, pal);
    if (drawn) drawBoard(ctx, drawn, xf, pal, overlay, things);
  }, [size, xf, drawn, overlay, unit, things]);

  // ---- Zooming and panning with the trackpad or wheel -------------------------------
  useEffect(() => {
    const canvas = canvasRef.current!;
    let gesture: { start: View; at: Pt } | null = null;
    const zoomAt = (v: View, s: Pt, zoom: number): View => {
      const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
      const c = centre();
      const t: Pt = [v.cx + (s[0] - c[0]) / v.zoom, v.cy + (s[1] - c[1]) / v.zoom];
      return { zoom: z, cx: t[0] - (s[0] - c[0]) / z, cy: t[1] - (s[1] - c[1]) / z };
    };
    const local = (e: { clientX: number; clientY: number }): Pt => {
      const r = canvas.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (gesture) return; // Safari's own pinch events are handling it
      const v = viewRef.current;
      // A trackpad pinch sends small steps; a mouse wheel's notch is capped to about 35%.
      if (e.ctrlKey || e.metaKey) setView(zoomAt(v, local(e), v.zoom * Math.exp(-Math.max(-30, Math.min(30, e.deltaY)) * 0.01)));
      else setView({ ...v, cx: v.cx + e.deltaX / v.zoom, cy: v.cy + e.deltaY / v.zoom });
    };
    // WebKit (the Mac app) reports trackpad pinches as gesture events with a scale.
    type GestureLike = Event & { scale: number; clientX: number; clientY: number };
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gesture = { start: viewRef.current, at: local(e as GestureLike) };
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      if (!gesture) return;
      setView(zoomAt(gesture.start, gesture.at, gesture.start.zoom * (e as GestureLike).scale));
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      gesture = null;
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('gesturestart', onGestureStart);
    canvas.addEventListener('gesturechange', onGestureChange);
    canvas.addEventListener('gestureend', onGestureEnd);
    return () => {
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('gesturestart', onGestureStart);
      canvas.removeEventListener('gesturechange', onGestureChange);
      canvas.removeEventListener('gestureend', onGestureEnd);
    };
  }, [centre]);

  // ---- Finishing a cell -----------------------------------------------------------
  const finishPoly = useCallback(() => {
    setPoly((pts) => {
      if (pts.length >= 3) queueMicrotask(() => edit({ op: 'add-cell', points: pts }));
      return [];
    });
  }, []);

  // ---- Keys -----------------------------------------------------------------------
  useEffect(() => {
    const toolKeys: Record<string, Tool> = { v: 'select', z: 'zone', c: 'cell', n: 'node', l: 'channel' };
    const onDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAlt(true);
      if (inputFocused() || dialogOpen()) return;
      const cmd = e.metaKey || e.ctrlKey;
      const ids = selectedIds();
      const doc = app.get().board;
      if (e.key === ' ' && !e.repeat) {
        setSpace(true);
        e.preventDefault();
        return;
      }
      if (app.get().play) {
        // In a playtest the design cannot change: Escape stops looking at a place or thing.
        if (e.key === 'Escape') setInspect(null);
        return;
      }
      if (e.key === 'Escape') {
        if (editor.get().placing) editor.set({ placing: null });
        else if (poly.length) setPoly([]);
        else if (actRef.current) setAct(null);
        else app.set({ selection: null });
        return;
      }
      if (e.key === 'Enter' && poly.length >= 3) {
        e.preventDefault();
        finishPoly();
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        if (poly.length) setPoly((p) => p.slice(0, -1));
        else if (ids.length) edit({ op: 'delete', ids });
        return;
      }
      if (cmd && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        if (!ids.length || !doc) return;
        const zone = ids.length === 1 ? indexOf(doc).entities.get(ids[0]) : undefined;
        const s = app.get().project?.manifest.snap ?? 5;
        if (zone?.kind === 'zone') edit({ op: 'duplicate', ids, dx: zone.zone.rect.w + s * 2, dy: 0 });
        else edit({ op: 'duplicate', ids, dx: s * 2, dy: s * 2 });
        return;
      }
      if (cmd || e.altKey) return;
      if (e.key === '[' || e.key === ']') {
        const deg = (e.key === ']' ? 15 : -15) * (e.shiftKey ? 1 / 3 : 1);
        const placing = editor.get().placing;
        if (placing) editor.set({ placing: { ...placing, degrees: placing.degrees + deg } });
        else if (ids.length) edit({ op: 'rotate', ids, degrees: deg });
        return;
      }
      if (e.key.startsWith('Arrow') && ids.length) {
        e.preventDefault();
        const s = (app.get().project?.manifest.snap ?? 5) * (e.shiftKey ? 10 : 1);
        const d: Pt = e.key === 'ArrowLeft' ? [-s, 0] : e.key === 'ArrowRight' ? [s, 0] : e.key === 'ArrowUp' ? [0, -s] : [0, s];
        edit({ op: 'move', ids, dx: d[0], dy: d[1] });
        return;
      }
      const k = e.key.toLowerCase();
      if (toolKeys[k]) {
        editor.set({ tool: toolKeys[k], placing: null });
        setPoly([]);
        return;
      }
      if (k === 'g') {
        const z = zoneOfSelection(doc, ids);
        if (z) void openGenerator(z);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === ' ') setSpace(false);
      if (e.key === 'Alt') setAlt(false);
    };
    const onBlur = () => {
      setSpace(false);
      setAlt(false);
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [poly, finishPoly, setAct]);

  // Leaving the cell tool drops a half-drawn cell.
  useEffect(() => {
    if (ed.tool !== 'cell') setPoly([]);
  }, [ed.tool]);

  // ---- Pointer --------------------------------------------------------------------
  const local = (e: React.PointerEvent | React.MouseEvent): Pt => {
    const r = canvasRef.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const select = (ids: string[]) => app.set({ selection: selectionFor(ids) });

  const onPointerDown = (e: React.PointerEvent) => {
    if (!board) return;
    try {
      canvasRef.current!.setPointerCapture(e.pointerId);
    } catch {
      // A pointer the browser no longer tracks; the drag still works inside the canvas.
    }
    const s = local(e);
    const t = toTable(xf, s);
    if (e.button === 1 || space || e.button === 2) {
      setAct({ kind: 'pan', startS: s, start: view });
      return;
    }
    if (e.button !== 0) return;

    if (play && source && playPlayers) {
      const hit = playHit(play.world.doc, xf, s, playPlayers, source);
      // While the rules ask, a click on one of the choices picks it.
      if (hit && choices.length) {
        const here = choices.filter((c) => c.node === hit.node && c.seat === hit.seat);
        const onThing = hit.kind === 'thing' && hit.index >= 0;
        const choice = onThing ? here.find((c) => c.index === hit.index) : (here.find((c) => c.index === null) ?? (here.length === 1 ? here[0] : undefined));
        if (choice) {
          playPick(choice.option);
          return;
        }
      }
      if (hit?.kind === 'thing' || hit?.kind === 'chip') {
        const from = { node: hit.node, seat: hit.seat };
        const items = source.items(hit.node, hit.seat);
        const resource = hit.kind === 'chip' ? hit.resource : null;
        const index = hit.kind === 'thing' ? hit.index : -1;
        const item = index >= 0 ? items[index] : null;
        const label = resource
          ? `1 ${play.world.doc.resources.find((r) => r.id === resource)?.name ?? resource}`
          : item
            ? item.component
              ? item.component.name || item.component.id
              : `A ${item.template.name.toLowerCase()}`
            : 'One at random';
        setAct({ kind: 'play-drag', from, index, resource, label, startS: s, s, moved: false, target: null });
      } else setInspect(hit ? { kind: 'place', place: placeFor(play.world, hit.node, hit.seat) } : null);
      return;
    }

    if (ed.placing) {
      const at = snapOn ? snapToGrid(t, step) : t;
      if (edit({ op: 'place-layout', layout: ed.placing.layout, at, degrees: ed.placing.degrees }) && !e.shiftKey) editor.set({ placing: null });
      return;
    }

    switch (ed.tool) {
      case 'select': {
        const ids = selectedIds();
        if (ids.length === 1) {
          const only = indexOf(board).entities.get(ids[0]);
          if (only?.kind === 'zone') {
            const h = zoneHandles(xf, only.zone.rect).find((x) => dist(x.p, s) <= 7);
            if (h) {
              setAct({ kind: 'resize', id: only.zone.id, handle: h.h, start: only.zone.rect, r: only.zone.rect });
              return;
            }
          }
        }
        const hit = hitTest(board, xf, s, measure, players);
        if (hit?.kind === 'node' && hit.copy) {
          // A node on a seat's copy is the zone's own node: it is selected, not moved from here.
          select(e.shiftKey ? (ids.includes(hit.id) ? ids.filter((x) => x !== hit.id) : [...ids, hit.id]) : [hit.id]);
          return;
        }
        if (hit && hit.kind !== 'zone-inside') {
          let next = ids;
          if (e.shiftKey) next = ids.includes(hit.id) ? ids.filter((x) => x !== hit.id) : [...ids, hit.id];
          else if (!ids.includes(hit.id)) next = [hit.id];
          select(next);
          if (next.includes(hit.id)) setAct({ kind: 'move', ids: next, startT: t, d: [0, 0], moved: false, startS: s, pick: next.length > 1 && ids.includes(hit.id) && !e.shiftKey ? hit.id : undefined });
          return;
        }
        // Started on a zone's empty space: a click selects the zone, a drag selects an area.
        setAct({ kind: 'marquee', a: s, b: s, add: e.shiftKey, zone: hit?.kind === 'zone-inside' ? hit.id : undefined });
        return;
      }
      case 'zone': {
        const a = snapOn ? snapToGrid(t, step) : t;
        setAct({ kind: 'zone', a, b: a });
        return;
      }
      case 'cell':
        setAct({ kind: 'press-cell', startS: s });
        return;
      case 'node': {
        const spot = nodeSpot(board, xf, t, step, snapOn);
        edit({ op: 'add-node', anchor: spot.anchor, type: ed.nodeType });
        return;
      }
      case 'channel': {
        const from = endAt(board, xf, s, measure);
        if (from) setAct({ kind: 'link', from, fromS: s, toS: s, target: null });
        return;
      }
    }
  };

  /** The interaction after the pointer reaches `s` (screen) / `t` (table). Panning is handled apart. */
  const advance = (cur: Exclude<Interaction, null>, s: Pt, t: Pt): Interaction => {
    if (!board) return cur;
    switch (cur.kind) {
      case 'marquee':
        return { ...cur, b: s };
      case 'move': {
        if (!cur.moved && dist(s, cur.startS) < 3) return cur;
        const raw: Pt = [t[0] - cur.startT[0], t[1] - cur.startT[1]];
        return { ...cur, moved: true, d: snapOn ? moveSnap(board, cur.ids, raw, step, xf) : raw };
      }
      case 'zone':
        return { ...cur, b: snapOn ? snapToGrid(t, step) : t };
      case 'resize': {
        const p = snapOn ? snapToGrid(t, step) : t;
        const r0 = cur.start;
        let x0 = r0.x;
        let y0 = r0.y;
        let x1 = r0.x + r0.w;
        let y1 = r0.y + r0.h;
        if (cur.handle.includes('w')) x0 = Math.min(p[0], x1 - step);
        if (cur.handle.includes('e')) x1 = Math.max(p[0], x0 + step);
        if (cur.handle.includes('n')) y0 = Math.min(p[1], y1 - step);
        if (cur.handle.includes('s')) y1 = Math.max(p[1], y0 + step);
        return { ...cur, r: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
      }
      case 'press-cell':
        if (dist(s, cur.startS) <= 4) return cur;
        return { kind: 'cell-rect', a: snapPoint(board, xf, toTable(xf, cur.startS), step, snapOn).p, b: snapPoint(board, xf, t, step, snapOn).p };
      case 'cell-rect':
        return { ...cur, b: snapPoint(board, xf, t, step, snapOn).p };
      case 'link': {
        const target = endAt(board, xf, s, measure);
        return { ...cur, toS: s, target: target && target !== cur.from ? target : null };
      }
      case 'play-drag': {
        if (!cur.moved && dist(s, cur.startS) < 4) return cur;
        const hit = play && source && playPlayers ? playHit(play.world.doc, xf, s, playPlayers, source) : null;
        return { ...cur, s, moved: true, target: hit ? { node: hit.node, seat: hit.seat } : null };
      }
      case 'pan':
        return cur;
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const s = local(e);
    setCursorS(s);
    const cur = actRef.current;
    if (!cur || !(board || play)) return;
    if (cur.kind === 'pan') {
      setView({ ...cur.start, cx: cur.start.cx - (s[0] - cur.startS[0]) / cur.start.zoom, cy: cur.start.cy - (s[1] - cur.startS[1]) / cur.start.zoom });
      return;
    }
    const next = advance(cur, s, toTable(xf, s));
    if (next !== cur) setAct(next);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const cur = actRef.current;
    setAct(null);
    if (!cur || !(board || play)) return;
    const s = local(e);
    const t = toTable(xf, s);
    const a = advance(cur, s, t)!;
    if (a.kind === 'play-drag') return dropPlay(a);
    if (!board) return;
    switch (a.kind) {
      case 'marquee': {
        const r = rectFrom(toTable(xf, a.a), toTable(xf, a.b));
        if (r.w * xf.zoom < 3 && r.h * xf.zoom < 3) {
          if (a.zone) {
            const ids = selectedIds();
            select(!a.add ? [a.zone] : ids.includes(a.zone) ? ids.filter((x) => x !== a.zone) : [...ids, a.zone]);
          } else if (!a.add) app.set({ selection: null });
          return;
        }
        const ids = inside(board, r);
        select(a.add ? [...new Set([...selectedIds(), ...ids])] : ids);
        return;
      }
      case 'move':
        if (a.moved && (a.d[0] || a.d[1])) edit({ op: 'move', ids: a.ids, dx: a.d[0], dy: a.d[1] });
        // A click (no drag) on one of several selected things selects it alone.
        else if (!a.moved && a.pick && !e.shiftKey) select([a.pick]);
        return;
      case 'zone': {
        const r = rectFrom(a.a, a.b);
        if (r.w < 1 || r.h < 1) return;
        void promptText('New zone', 'Zone name', `Zone ${board.zones.length + 1}`, 'Make zone').then((name) => {
          if (name !== null && edit({ op: 'add-zone', name, rect: r })) editor.set({ tool: 'select' });
        });
        return;
      }
      case 'resize':
        if (a.r !== a.start) edit({ op: 'set-zone', id: a.id, rect: a.r });
        return;
      case 'press-cell': {
        const sp = snapPoint(board, xf, t, step, snapOn, poly.slice(0, 1));
        if (poly.length >= 3 && dist(toScreen(xf, sp.p), toScreen(xf, poly[0])) <= 9) finishPoly();
        else if (!poly.length || dist(toScreen(xf, sp.p), toScreen(xf, poly[poly.length - 1])) > 2) setPoly([...poly, sp.p]);
        return;
      }
      case 'cell-rect': {
        const r = rectFrom(a.a, a.b);
        if (r.w > 0 && r.h > 0) edit({ op: 'add-cell', points: rectPoints(r) });
        return;
      }
      case 'link':
        if (a.target) edit({ op: 'add-channel', from: a.from, to: a.target, type: ed.channelType });
        return;
    }
  };

  /** A thing or a chip let go: a move, a draw or a transfer to the place it is over; a click looks at it. */
  const dropPlay = (a: Extract<Interaction, { kind: 'play-drag' }>) => {
    const p = app.get().play;
    if (!p) return;
    const from = placeFor(p.world, a.from.node, a.from.seat);
    if (!a.moved) {
      const id = a.index >= 0 && !a.resource ? thingAt(p, from, a.index) : null;
      setInspect(id ? { kind: 'thing', id } : { kind: 'place', place: from });
      return;
    }
    if (!a.target) return;
    const to = placeFor(p.world, a.target.node, a.target.seat);
    if (to === from) return;
    if (a.resource) return void playRequest({ kind: 'transfer', resource: a.resource, from, to });
    const holds = nodeOf(p.world, from)?.holds;
    if (a.index < 0 || (holds === 'stack' && a.index === 0)) return void playRequest({ kind: 'draw', from, to });
    const thing = thingAt(p, from, a.index);
    if (thing) void playRequest({ kind: 'move', thing, to });
  };

  // ---- Cursor ---------------------------------------------------------------------
  let cursor = 'cursor-default';
  if (space || act?.kind === 'pan') cursor = act?.kind === 'pan' ? 'cursor-grabbing' : 'cursor-grab';
  else if (ed.placing || ed.tool !== 'select') cursor = 'cursor-crosshair';
  else if (act?.kind === 'move') cursor = 'cursor-move';
  else if (act?.kind === 'play-drag') cursor = act.moved ? 'cursor-grabbing' : 'cursor-pointer';
  else if (play) cursor = 'cursor-default';
  else if (overlay.hover) cursor = 'cursor-pointer';

  const ids = selectedIds(selection);
  const targetZone = zoneOfSelection(board, ids);
  const empty = !!board && board.zones.length === 0;

  return (
    <div className="absolute inset-0">
      <canvas
        ref={canvasRef}
        data-testid="board-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setAct(null)}
        onPointerLeave={() => setCursorS(null)}
        onDoubleClick={() => ed.tool === 'cell' && poly.length >= 3 && finishPoly()}
        onContextMenu={(e) => e.preventDefault()}
        className={cx('absolute inset-0 h-full w-full touch-none', cursor)}
      />
      {play ? <PlayBar left={insets.left} right={insets.right} /> : <Toolbar left={insets.left} targetZone={targetZone} poly={poly.length} />}
      {act?.kind === 'play-drag' && act.moved && (
        <div className="chrome pointer-events-none absolute z-30 flex items-center gap-1.5 rounded-lg border border-accent bg-surface px-2 py-1 text-[0.8125rem] shadow-pop" style={{ left: act.s[0] + 12, top: act.s[1] + 10 }}>
          {act.label}
        </div>
      )}
      {play && <PlayCover />}
      {!play && empty && (
        <div className="pointer-events-none absolute flex items-center justify-center" style={{ left: insets.left, right: insets.right, bottom: insets.bottom, top: 0 }}>
          <p className="chrome rounded-full border border-line bg-surface/95 px-4 py-1.5 text-sm text-muted">Start with a zone: press Z, then drag out a board, a player area or a market.</p>
        </div>
      )}
      <div className="chrome absolute flex items-center gap-2" style={{ right: insets.right + 10, bottom: insets.bottom + 10 }}>
        <span className="rounded-lg bg-surface/90 px-2 py-1 text-[0.75rem] text-muted" title="Snapping step (set it in the project's properties)">
          {snapOn ? `Snap ${formatLength(step, unit)}` : 'Snap off'}
        </span>
        <button
          type="button"
          title="Fit the whole board in view"
          onClick={() => fitTo(boardBounds(board))}
          className="rounded-lg border border-line bg-surface/90 px-2 py-1 font-mono text-[0.75rem] text-muted shadow-card hover:text-ink"
          data-testid="zoom"
        >
          {Math.round((view.zoom / BASE_ZOOM) * 100)}%
        </button>
      </div>
    </div>
  );
}

/** Zones, cells, nodes and channels entirely inside a table rectangle. */
function inside(doc: BoardDoc, r: Rect): string[] {
  const within = (p: Pt) => p[0] >= r.x && p[0] <= r.x + r.w && p[1] >= r.y && p[1] <= r.y + r.h;
  const out: string[] = [];
  const nodeIn = new Set<string>();
  for (const z of doc.zones) {
    if (rectPoints(z.rect).every(within)) out.push(z.id);
    for (const c of z.cells) if (c.points.length && c.points.every(within)) out.push(c.id);
    for (const n of z.nodes)
      if (within(nodePos(z, n))) {
        out.push(n.id);
        nodeIn.add(n.id);
      }
  }
  for (const z of doc.zones) for (const c of z.channels) if (nodeIn.has(c.from) && nodeIn.has(c.to)) out.push(c.id);
  // A whole zone stands for its contents.
  const zones = new Set(out.filter((id) => doc.zones.some((z) => z.id === id)));
  if (zones.size === 0) return out;
  const index = indexOf(doc);
  return out.filter((id) => zones.has(id) || !zones.has(index.entities.get(id)?.zone.id ?? ''));
}

/**
 * Snapping a move: a moved cell's corner onto another cell's corner when one is in reach,
 * else the first thing moved onto the grid.
 */
function moveSnap(doc: BoardDoc, ids: string[], raw: Pt, step: number, xf: Xf): Pt {
  const index = indexOf(doc);
  const sel = new Set(ids);
  const moving: Pt[] = [];
  let ref: Pt | null = null;
  for (const id of ids) {
    const e = index.entities.get(id);
    if (!e) continue;
    if (e.kind === 'zone') ref ??= [e.zone.rect.x, e.zone.rect.y];
    if (e.kind === 'cell') {
      ref ??= e.cell.points[0];
      if (moving.length < 400) moving.push(...e.cell.points);
    }
    if (e.kind === 'node' && e.node.anchor.at === 'free') ref ??= e.node.anchor.pos;
  }
  for (const id of ids) {
    const c = parseSeatCopyId(id);
    const z = c && index.entities.get(c.zone);
    if (c && z?.kind === 'zone') {
      const at = seatCopyAt(z.zone, c.seat);
      ref ??= [at.x, at.y];
    }
  }
  if (moving.length) {
    const reach = 9 / xf.zoom;
    let best: Pt | null = null;
    let bestD = reach;
    for (const z of doc.zones) {
      if (sel.has(z.id)) continue;
      for (const c of z.cells) {
        if (sel.has(c.id)) continue;
        for (const q of c.points)
          for (const p of moving) {
            const d = Math.hypot(p[0] + raw[0] - q[0], p[1] + raw[1] - q[1]);
            if (d < bestD) {
              bestD = d;
              best = [q[0] - p[0], q[1] - p[1]];
            }
          }
      }
    }
    if (best) return best;
  }
  if (!ref) return raw;
  const target = snapToGrid([ref[0] + raw[0], ref[1] + raw[1]], step);
  return [target[0] - ref[0], target[1] - ref[1]];
}
