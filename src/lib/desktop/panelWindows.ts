import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { ASKS_IN_MAIN_WINDOW, dispatchPanelAction } from '../actions';
import { base64ToBytes, bytesToBase64 } from '../platform/bytes';
import { setAssetSource } from '../things/assetCache';
import { PANELS, PANEL_IDS, dockPanel, layout, setFloatingRect, type Rect } from '../layout';
import { app, log, panelView, type PanelAction, type PanelId, type PanelView } from '../store';

/**
 * Floating panels as windows of their own (desktop app only). The main window owns the
 * project; a panel window gets the panels' view as an event whenever it changes and
 * sends its actions back as events. Closing a panel's window docks the panel again.
 */

const windows = new Map<PanelId, WebviewWindow>();
/** Windows being closed because the project closed: their panels stay floating for next time. */
const hiding = new Set<PanelId>();
let queue = Promise.resolve();

const labelOf = (id: PanelId) => `panel-${id}`;

function create(id: PanelId, rect: Rect) {
  const win = new WebviewWindow(labelOf(id), {
    url: `index.html#panel=${id}`,
    title: PANELS[id].title,
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    minWidth: 220,
    minHeight: 140,
    backgroundColor: '#faeeda',
    dragDropEnabled: false,
  });
  windows.set(id, win);
  void win.once('tauri://destroyed', () => {
    windows.delete(id);
    if (hiding.delete(id)) return;
    dockPanel(id);
  });
  void win.once('tauri://error', (e) => {
    windows.delete(id);
    log('error', `Could not open the ${PANELS[id].title} window: ${String(e.payload)}`);
    dockPanel(id);
  });
}

async function reconcile() {
  const open = !!app.get().project;
  const floating = layout.get().floating;
  for (const id of PANEL_IDS) {
    const rect = floating[id];
    const win = windows.get(id);
    if (open && rect && !win) create(id, rect);
    else if (win && (!open || !rect)) {
      if (!open) hiding.add(id);
      windows.delete(id);
      await win.close().catch(() => undefined);
    }
  }
}

function schedule() {
  queue = queue.then(reconcile, reconcile);
}

/** Closes every panel window, keeping their panels floating for next time. */
export async function hidePanelWindows() {
  for (const [id, win] of [...windows]) {
    hiding.add(id);
    windows.delete(id);
    await win.destroy().catch(() => undefined);
  }
}

export function startPanelHost() {
  let last: PanelView | null = null;
  app.subscribe(() => {
    const view = panelView();
    if (view === last) return;
    last = view;
    void emit('panel-view', view);
  });
  void listen<PanelAction>('panel-action', (e) => {
    // Questions and dialogs open in the main window, so bring it to the front for them.
    if (ASKS_IN_MAIN_WINDOW.has(e.payload.type)) void getCurrentWindow().setFocus();
    dispatchPanelAction(e.payload);
  });
  void listen('panel-ready', () => void emit('panel-view', panelView()));
  void listen<{ id: PanelId; rect: Rect }>('panel-rect', (e) => setFloatingRect(e.payload.id, e.payload.rect));
  // A panel window drawing a face asks for an asset's bytes; the view carries only its ID and hash.
  void listen<AssetRequest>('asset-request', (e) => {
    const a = app.get().board?.assets.find((x) => x.id === e.payload.id);
    const reply: AssetReply = { ...e.payload, file: a?.file ?? null, base64: a ? bytesToBase64(a.data) : null };
    void emit('asset-data', reply);
  });

  let wasOpen = !!app.get().project;
  app.subscribe(() => {
    const open = !!app.get().project;
    if (open !== wasOpen) {
      wasOpen = open;
      schedule();
    }
  });
  let lastFloating = layout.get().floating;
  layout.subscribe(() => {
    const floating = layout.get().floating;
    // Only which panels float matters here; a panel window reports its own moves.
    const keys = (f: typeof floating) => PANEL_IDS.filter((id) => f[id]).join();
    if (keys(floating) !== keys(lastFloating)) schedule();
    lastFloating = floating;
  });
  schedule();
}

/** Where a point in the main window's page is on screen, in points. */
export async function pageToScreen(x: number, y: number): Promise<{ x: number; y: number }> {
  const win = getCurrentWindow();
  const [pos, scale] = await Promise.all([win.innerPosition(), win.scaleFactor()]);
  return { x: pos.x / scale + x, y: pos.y / scale + y };
}

// ---------------------------------------------------------------------------------
// Inside a panel's own window.

interface AssetRequest {
  id: string;
  hash: string;
}
interface AssetReply extends AssetRequest {
  file: string | null;
  base64: string | null;
}

/** How long a panel window waits for an asset's bytes before drawing it as missing. */
const ASSET_WAIT_MS = 15000;

function askForAssets() {
  const waiting = new Map<string, ((r: AssetReply) => void)[]>();
  void listen<AssetReply>('asset-data', (e) => {
    const key = `${e.payload.id}#${e.payload.hash}`;
    const ws = waiting.get(key);
    waiting.delete(key);
    for (const w of ws ?? []) w(e.payload);
  });
  setAssetSource(
    (id, hash) =>
      new Promise((resolve) => {
        const key = `${id}#${hash}`;
        const timer = setTimeout(() => resolve(null), ASSET_WAIT_MS);
        const ws = waiting.get(key) ?? [];
        ws.push((r) => {
          clearTimeout(timer);
          resolve(r.base64 !== null && r.file !== null ? { data: base64ToBytes(r.base64), file: r.file } : null);
        });
        waiting.set(key, ws);
        void emit('asset-request', { id, hash } satisfies AssetRequest);
      }),
  );
}

export function startPanelClient(id: PanelId, onView: (view: PanelView) => void) {
  askForAssets();
  void listen<PanelView>('panel-view', (e) => onView(e.payload)).then(() => emit('panel-ready'));
  const win = getCurrentWindow();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const report = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const [pos, size, scale] = await Promise.all([win.outerPosition(), win.innerSize(), win.scaleFactor()]);
      void emit('panel-rect', { id, rect: { x: pos.x / scale, y: pos.y / scale, width: size.width / scale, height: size.height / scale } });
    }, 250);
  };
  void win.onMoved(report);
  void win.onResized(report);
}

export function sendPanelAction(action: PanelAction) {
  void emit('panel-action', action);
}
