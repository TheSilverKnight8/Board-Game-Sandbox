import { boardPanelView, type BoardPanelView, type SelectionDetail } from './board/view';
import type { BrokenFile } from './board/files';
import { emptyLibrary, type Library } from './board/library';
import type { BoardOp } from './board/ops';
import type { BoardDoc } from './board/model';
import type { Unit } from './board/units';
import { createStore } from './createStore';
import { FOLDERS, ProjectError, folderOf, type FolderKey } from './project/format';
import { isDirty, withManifest, type Project } from './project/project';

export type PanelId = 'tree' | 'properties' | 'console';

/**
 * What is selected: in the project tree, on the board canvas, or both. Board selections
 * hold zones, cells, nodes and channels by ID, one or many.
 */
export type Selection =
  | { kind: 'project' }
  | { kind: 'folder'; key: FolderKey }
  | { kind: 'file'; path: string }
  | { kind: 'board'; ids: string[] }
  | { kind: 'type'; id: string }
  | { kind: 'layout'; id: string }
  | { kind: 'library'; file: string }
  | null;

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
  /** The project's board, read from its files when it opened. Edits change both. */
  board: BoardDoc | null;
  /** Board files that could not be read: kept exactly as they are and out of the editor. */
  boardBroken: BrokenFile[];
  /** Board edits that can be undone and redone (Caleb: undo and redo). */
  history: { past: BoardDoc[]; future: BoardDoc[] };
  /** The app's library of saved layouts and path presets. */
  library: Library;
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
  board: null,
  boardBroken: [],
  history: { past: [], future: [] },
  library: emptyLibrary(),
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

/** The board IDs selected, if the selection is on the board. */
export function selectedIds(s: Selection = app.get().selection): string[] {
  return s?.kind === 'board' ? s.ids : [];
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
  unit: Unit;
  /** Snapping step in millimetres. */
  snap: number;
  canUndo: boolean;
  canRedo: boolean;
  folders: { key: FolderKey; label: string; folder: string; holds: string; stage: number; files: PanelFile[] }[];
  /** Files that are not the manifest and not in one of the project's folders. */
  others: PanelFile[];
  board: BoardPanelView | null;
  detail: SelectionDetail | null;
  selection: Selection;
  console: ConsoleLine[];
}

export type PanelAction =
  | { type: 'select'; selection: Selection }
  | { type: 'rename-project'; name: string }
  | { type: 'set-unit'; unit: Unit }
  | { type: 'set-snap'; snap: number }
  | { type: 'clear-console' }
  | { type: 'save' }
  | { type: 'dock'; panel: PanelId }
  | { type: 'edit'; op: BoardOp }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'generate'; zone: string }
  | { type: 'save-layout'; ids: string[] }
  | { type: 'place-layout'; layout: string }
  | { type: 'delete-type'; id: string }
  | { type: 'library-add'; id: string }
  | { type: 'library-take'; file: string }
  | { type: 'library-remove'; file: string }
  | { type: 'show'; ids: string[] };

let lastView: { s: AppState; view: PanelView } | null = null;

export function panelView(s: AppState = app.get()): PanelView {
  if (
    lastView &&
    lastView.s.project === s.project &&
    lastView.s.board === s.board &&
    lastView.s.boardBroken === s.boardBroken &&
    lastView.s.history === s.history &&
    lastView.s.library === s.library &&
    lastView.s.selection === s.selection &&
    lastView.s.console === s.console
  )
    return lastView.view;
  const p = s.project;
  const files = p ? [...p.files].map(([path, data]) => ({ path, size: data.length })) : [];
  const board = p && s.board ? boardPanelView(s.board, s.boardBroken, s.library, s.selection, p.manifest.unit) : null;
  const view: PanelView = {
    open: !!p,
    name: p?.manifest.name ?? '',
    root: p?.root ?? '',
    version: p?.manifest.version ?? 0,
    dirty: !!p && isDirty(p),
    unit: p?.manifest.unit ?? 'cm',
    snap: p?.manifest.snap ?? 5,
    canUndo: s.history.past.length > 0,
    canRedo: s.history.future.length > 0,
    folders: FOLDERS.map((f) => ({ ...f, files: files.filter((file) => folderOf(file.path)?.key === f.key) })),
    others: files.filter((file) => file.path !== 'manifest.json' && !folderOf(file.path)),
    board: board?.view ?? null,
    detail: board?.detail ?? null,
    selection: s.selection,
    console: s.console,
  };
  lastView = { s, view };
  return view;
}
