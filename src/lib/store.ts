import { createStore } from './createStore';
import { FOLDERS, ProjectError, folderOf, type FolderKey } from './project/format';
import { isDirty, withManifest, type Project } from './project/project';

export type PanelId = 'tree' | 'properties' | 'console';

/** What is selected in the project tree, and shown in the properties panel. */
export type Selection = { kind: 'project' } | { kind: 'folder'; key: FolderKey } | { kind: 'file'; path: string } | null;

export interface ConsoleLine {
  id: number;
  time: number;
  tone: 'info' | 'ok' | 'warn' | 'error';
  text: string;
}

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'latest' }
  | { kind: 'available'; version: string }
  | { kind: 'installing'; percent: number | null }
  | { kind: 'error'; message: string };

export interface AppState {
  project: Project | null;
  selection: Selection;
  console: ConsoleLine[];
  /** A message for Home, such as why a folder would not open. */
  homeError: string | null;
  /** What the app is doing that takes a moment ("Saving"), or null. */
  busy: string | null;
  update: UpdateState;
}

export const app = createStore<AppState>({
  project: null,
  selection: null,
  console: [],
  homeError: null,
  busy: null,
  update: { kind: 'idle' },
});
export const useApp = app.use;

const CONSOLE_LIMIT = 500;
let lineId = 1;

/** Adds a line to the console. */
export function log(tone: ConsoleLine['tone'], text: string) {
  app.set((s) => ({ console: [...s.console, { id: lineId++, time: Date.now(), tone, text }].slice(-CONSOLE_LIMIT) }));
}

export function errorText(e: unknown): string {
  if (e instanceof ProjectError || e instanceof Error) return e.message;
  return String(e);
}

export function dirty(): boolean {
  const p = app.get().project;
  return !!p && isDirty(p);
}

export function renameProject(name: string) {
  const p = app.get().project;
  const trimmed = name.trim();
  if (!p || trimmed === '' || trimmed === p.manifest.name) return;
  app.set({ project: withManifest(p, { ...p.manifest, name: trimmed }) });
}

// ---------------------------------------------------------------------------------
// The panels' view. The panels draw only from this, and change things only through
// `PanelAction`s, so the same panel works docked in the main window and floating in a
// window of its own (which gets the view and sends actions as events).

export interface PanelFile {
  path: string;
  size: number;
}

export interface PanelView {
  open: boolean;
  name: string;
  root: string;
  version: number;
  dirty: boolean;
  folders: { key: FolderKey; label: string; folder: string; holds: string; stage: number; files: PanelFile[] }[];
  /** Files that are not the manifest and not in one of the project's folders. */
  others: PanelFile[];
  selection: Selection;
  console: ConsoleLine[];
}

export type PanelAction =
  | { type: 'select'; selection: Selection }
  | { type: 'rename-project'; name: string }
  | { type: 'clear-console' }
  | { type: 'save' }
  | { type: 'dock'; panel: PanelId };

let lastView: { project: Project | null; selection: Selection; console: ConsoleLine[]; view: PanelView } | null = null;

export function panelView(s: AppState = app.get()): PanelView {
  if (lastView && lastView.project === s.project && lastView.selection === s.selection && lastView.console === s.console) return lastView.view;
  const p = s.project;
  const files = p ? [...p.files].map(([path, data]) => ({ path, size: data.length })) : [];
  const view: PanelView = {
    open: !!p,
    name: p?.manifest.name ?? '',
    root: p?.root ?? '',
    version: p?.manifest.version ?? 0,
    dirty: !!p && isDirty(p),
    folders: FOLDERS.map((f) => ({ ...f, files: files.filter((file) => folderOf(file.path)?.key === f.key) })),
    others: files.filter((file) => file.path !== 'manifest.json' && !folderOf(file.path)),
    selection: s.selection,
    console: s.console,
  };
  lastView = { project: s.project, selection: s.selection, console: s.console, view };
  return view;
}
