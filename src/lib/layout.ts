import { createStore } from './createStore';
import type { PanelId } from './store';

/**
 * The workspace's layout (SPEC: Editors and tooling): the board canvas fills the back,
 * and the editor windows are docked around it by default: the project tree on the left,
 * the properties panel on the right, the console and log along the bottom. Any of them
 * can be dragged out to float. In the desktop app a floating panel is a window of its
 * own (Caleb: separate windows); in a browser it floats over the canvas.
 *
 * The layout belongs to the app, not to a project, and is remembered between launches.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type DockSide = 'left' | 'right' | 'bottom';

export interface Layout {
  left: number;
  right: number;
  bottom: number;
  /** Panels floating, with where they are: screen points in the desktop app, page points in a browser. */
  floating: Partial<Record<PanelId, Rect>>;
}

export const PANELS: Record<PanelId, { title: string; dock: DockSide }> = {
  tree: { title: 'Project', dock: 'left' },
  properties: { title: 'Properties', dock: 'right' },
  console: { title: 'Console and log', dock: 'bottom' },
};
export const PANEL_IDS = Object.keys(PANELS) as PanelId[];

export const DOCK_LIMITS: Record<DockSide, [number, number]> = { left: [180, 560], right: [200, 600], bottom: [96, 520] };
const DEFAULT: Layout = { left: 260, right: 300, bottom: 190, floating: {} };
const KEY = 'bgds.layout.v1';

function clamp(n: number, [lo, hi]: [number, number]) {
  return Math.min(hi, Math.max(lo, Math.round(n)));
}

function isRect(r: unknown): r is Rect {
  const o = r as Rect;
  return !!o && [o.x, o.y, o.width, o.height].every((n) => typeof n === 'number' && Number.isFinite(n)) && o.width > 0 && o.height > 0;
}

function load(): Layout {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Layout> | null;
    if (!raw || typeof raw !== 'object') return DEFAULT;
    const floating: Layout['floating'] = {};
    for (const id of PANEL_IDS) if (isRect(raw.floating?.[id])) floating[id] = raw.floating![id];
    return {
      left: clamp(Number(raw.left) || DEFAULT.left, DOCK_LIMITS.left),
      right: clamp(Number(raw.right) || DEFAULT.right, DOCK_LIMITS.right),
      bottom: clamp(Number(raw.bottom) || DEFAULT.bottom, DOCK_LIMITS.bottom),
      floating,
    };
  } catch {
    return DEFAULT;
  }
}

export const layout = createStore<Layout>(load());
export const useLayout = layout.use;

layout.subscribe(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(layout.get()));
  } catch {
    // Storage full or blocked: the layout just is not remembered.
  }
});

export function setDockSize(side: DockSide, px: number) {
  layout.set({ [side]: clamp(px, DOCK_LIMITS[side]) } as Partial<Layout>);
}

export function floatPanel(id: PanelId, rect: Rect) {
  layout.set((l) => ({ floating: { ...l.floating, [id]: rect } }));
}

export function setFloatingRect(id: PanelId, rect: Rect) {
  if (!layout.get().floating[id] || !isRect(rect)) return;
  layout.set((l) => ({ floating: { ...l.floating, [id]: rect } }));
}

export function dockPanel(id: PanelId) {
  if (!layout.get().floating[id]) return;
  layout.set((l) => {
    const floating = { ...l.floating };
    delete floating[id];
    return { floating };
  });
}

export function resetLayout() {
  layout.set({ ...DEFAULT, floating: {} });
}
