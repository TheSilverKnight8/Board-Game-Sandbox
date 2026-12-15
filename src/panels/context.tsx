import { createContext, useContext, type ReactNode } from 'react';
import { dispatchPanelAction } from '../lib/actions';
import { panelView, useApp, type PanelAction, type PanelView } from '../lib/store';

export interface PanelContextValue {
  view: PanelView;
  dispatch: (action: PanelAction) => void;
  /** Whether the panel is in the main window, beside the board (it can drag things onto it). */
  main?: boolean;
}

const PanelContext = createContext<PanelContextValue | null>(null);

export function usePanel(): PanelContextValue {
  const ctx = useContext(PanelContext);
  if (!ctx) throw new Error('A panel was drawn outside a panel provider.');
  return ctx;
}

/** Panels in the main window read the app's state directly. */
export function MainPanelProvider({ children }: { children: ReactNode }) {
  const view = useApp((s) => panelView(s));
  return <PanelContext.Provider value={{ view, dispatch: dispatchPanelAction, main: true }}>{children}</PanelContext.Provider>;
}

/** Panels in a window of their own get the view from the main window. */
export function RemotePanelProvider({ view, dispatch, children }: PanelContextValue & { children: ReactNode }) {
  return <PanelContext.Provider value={{ view, dispatch }}>{children}</PanelContext.Provider>;
}
