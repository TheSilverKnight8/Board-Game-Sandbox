import { useEffect, useState } from 'react';
import { CroswellMark } from './graphics/Logo';
import { IconButton } from './components/ui';
import { sendPanelAction, startPanelClient } from './lib/desktop/panelWindows';
import { historyKey } from './lib/keys';
import { PANELS } from './lib/layout';
import type { PanelId, PanelView } from './lib/store';
import { RemotePanelProvider } from './panels/context';
import { PANEL_COMPONENTS } from './panels/registry';
import { dockIcon } from './workspace/Docks';

/** A panel floating in a window of its own (desktop app). */
export function FloatingPanelApp({ id }: { id: PanelId }) {
  const [view, setView] = useState<PanelView | null>(null);
  useEffect(() => {
    startPanelClient(id, setView);
  }, [id]);
  // Undo and redo work from a floating panel too; the main window keeps the history.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const history = historyKey(e);
      if (!history) return;
      e.preventDefault();
      sendPanelAction({ type: history });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const Panel = PANEL_COMPONENTS[id];
  return (
    <div className="flex h-full flex-col bg-bg">
      <header className="chrome flex h-8 shrink-0 items-center gap-2 border-b border-line bg-raised pl-3 pr-1">
        <span className="label-caps truncate text-[0.75rem]">{PANELS[id].title}</span>
        <div className="flex-1" />
        <IconButton label="Dock in the main window" onClick={() => sendPanelAction({ type: 'dock', panel: id })} className="size-6">
          {dockIcon[PANELS[id].dock]}
        </IconButton>
      </header>
      <div className="min-h-0 flex-1">
        {view ? (
          <RemotePanelProvider view={view} dispatch={sendPanelAction}>
            <Panel />
          </RemotePanelProvider>
        ) : (
          <p className="p-3 text-sm text-muted">Connecting…</p>
        )}
      </div>
      <footer className="relative shrink-0 border-t border-line py-1">
        <div className="stripes stripes-br stripes-sm" aria-hidden />
        <div className="absolute inset-y-0 left-0 flex w-[23%] items-center justify-center">
          <CroswellMark className="h-3.5 text-ink" />
        </div>
      </footer>
    </div>
  );
}
