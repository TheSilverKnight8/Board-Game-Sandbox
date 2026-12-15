import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/archivo';
import '@fontsource-variable/jetbrains-mono';
import './index.css';
import App from './App';
import { FloatingPanelApp } from './FloatingPanelApp';
import { PANEL_IDS } from './lib/layout';
import { isDesktop } from './lib/platform';
import type { PanelId } from './lib/store';

// A floating panel's window loads the same page with #panel=<id>.
const panelMatch = /^#panel=(\w+)$/.exec(window.location.hash);
const panel = panelMatch && PANEL_IDS.includes(panelMatch[1] as PanelId) ? (panelMatch[1] as PanelId) : null;

if (isDesktop) {
  // The desktop app's menu bar, window handling, floating panel windows and updates
  // belong to the main window.
  if (!panel)
    void import('./lib/desktop/start').then((m) => m.startDesktop());
  // The Mac's own context menu (Reload, Inspect) is not part of the app.
  window.addEventListener('contextmenu', (e) => {
    if (!(e.target as HTMLElement).closest('input, textarea, [contenteditable]')) e.preventDefault();
  });
}

// Development only: lets the automated tests look inside the running app.
if (import.meta.env.DEV && !isDesktop) {
  void Promise.all([
    import('./lib/platform/browser'),
    import('./lib/store'),
    import('./lib/layout'),
    import('./lib/actions'),
    import('./lib/boardActions'),
    import('./lib/editorState'),
    import('./workspace/BoardCanvas'),
  ]).then(([disk, store, layout, actions, board, editorState, canvas]) => {
    (window as unknown as Record<string, unknown>).__bgds = { disk: disk.memoryDisk, app: store.app, layout: layout.layout, actions, board, editor: editorState.editor, canvas: canvas.canvasProbe };
  });
}

createRoot(document.getElementById('root')!).render(<StrictMode>{panel ? <FloatingPanelApp id={panel} /> : <App />}</StrictMode>);
