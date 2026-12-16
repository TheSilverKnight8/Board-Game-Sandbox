import { dispatchPlay } from './play/session';
import { createElement } from 'react';
import { choose, openDialog } from '../components/dialogs';
import { NewProjectDialog, type NewProjectAnswer } from '../components/NewProjectDialog';
import {
  addKind,
  addToLibrary,
  clearBoard,
  deleteThing,
  deleteType,
  edit,
  importAssets,
  importCsv,
  loadBoard,
  loadLibrary,
  openGenerator,
  openTemplate,
  openRules,
  openRulesFor,
  newRulesFile,
  typeRules,
  placeLayout,
  redo,
  removeFromLibrary,
  saveLayout,
  setDesigner,
  takeFromLibrary,
  undo,
} from './boardActions';
import { editor } from './editorState';
import { PACK_EXTENSION } from '../config';
import { dockPanel } from './layout';
import { joinPath, parentPath, platform } from './platform';
import { createProject, isDirty, openProject, packProject, saveProject, unpackProject, type Project } from './project/project';
import { app, errorText, log, renameProject, type PanelAction } from './store';
import { withManifest } from './project/project';
import { defaultSnap } from './board/units';
import { readPlayers } from './project/format';

/**
 * What the menus, Home and the workspace's buttons do. Anything that would lose unsaved
 * changes asks first.
 */

let lastLocation: string | null = null;

async function withBusy<T>(label: string, work: () => Promise<T>): Promise<T> {
  app.set({ busy: label });
  try {
    return await work();
  } finally {
    app.set({ busy: null });
  }
}

function opened(project: Project, how: 'Created' | 'Opened' | 'Unpacked') {
  lastLocation = parentPath(project.root);
  app.set({ project, selection: { kind: 'project' }, homeError: null, console: [], play: null });
  log('ok', `${how} “${project.manifest.name}” ${how === 'Opened' ? 'from' : 'at'} ${project.root}`);
  loadBoard(project);
  void loadLibrary();
}

function failed(what: string, e: unknown) {
  const message = `${what}: ${errorText(e)}`;
  if (app.get().project) log('error', message);
  else app.set({ homeError: message });
}

/**
 * When there are unsaved changes, asks whether to save them. Resolves to true when it is
 * fine to go on (saved, or the changes are to be dropped) and false to stay.
 */
export async function settleUnsaved(doing: string): Promise<boolean> {
  const p = app.get().project;
  if (!p || !isDirty(p)) return true;
  const answer = await choose(
    `Save changes to “${p.manifest.name}”?`,
    `There are unsaved changes. ${doing} without saving drops them.`,
    [
      { label: 'Cancel', value: 'cancel' as const, variant: 'ghost' },
      { label: "Don't save", value: 'drop' as const },
      { label: 'Save', value: 'save' as const, variant: 'primary' },
    ],
    'cancel' as const,
  );
  if (answer === 'cancel') return false;
  if (answer === 'drop') return true;
  return save();
}

export async function newProject() {
  if (!(await settleUnsaved('Starting a new project'))) return;
  const location = lastLocation ?? (await platform.defaultLocation());
  const answer = await openDialog<NewProjectAnswer>((close) => createElement(NewProjectDialog, { location, close }));
  if (!answer) return;
  try {
    const project = await withBusy('Creating the project', () => createProject(platform, answer.location, answer.name, answer.unit));
    opened(project, 'Created');
  } catch (e) {
    failed('Could not create the project', e);
  }
}

export async function openFolder() {
  if (!(await settleUnsaved('Opening another project'))) return;
  const root = await platform.pickFolder('Open a project folder', lastLocation ?? undefined);
  if (!root) return;
  await openAt(root);
}

export async function openAt(root: string) {
  try {
    const project = await withBusy('Opening the project', () => openProject(platform, root));
    opened(project, 'Opened');
  } catch (e) {
    failed(`Could not open ${root}`, e);
  }
}

export async function openPacked() {
  if (!(await settleUnsaved('Opening another project'))) return;
  const packed = await platform.pickFile('Open a packed project', PACK_EXTENSION);
  if (!packed) return;
  const parent = await platform.pickFolder('Choose where to unpack the project folder', parentPath(packed));
  if (!parent) return;
  try {
    const root = await withBusy('Unpacking', () => unpackProject(platform, packed, parent));
    const project = await openProject(platform, root);
    opened(project, 'Unpacked');
  } catch (e) {
    failed(`Could not unpack ${packed}`, e);
  }
}

let lastSave = 0;

/** Cmd+S. Writes only what changed. Resolves to true when everything is saved. */
export async function save(): Promise<boolean> {
  const p = app.get().project;
  if (!p) return true;
  // The menu's shortcut and the page's own key handler can both fire for one press.
  if (app.get().busy === 'Saving' || Date.now() - lastSave < 250) return !isDirty(p);
  lastSave = Date.now();
  if (!isDirty(p)) {
    log('info', 'Nothing to save: no changes since the last save.');
    return true;
  }
  try {
    const result = await withBusy('Saving', () => saveProject(platform, p));
    // Keep anything changed while the save ran.
    const now = app.get().project;
    app.set({ project: now && now !== p ? { ...now, saved: result.project.saved } : result.project });
    const parts = [`${result.written} file${result.written === 1 ? '' : 's'} written`];
    if (result.removed) parts.push(`${result.removed} deleted`);
    log('ok', `Saved (${parts.join(', ')}).`);
    return true;
  } catch (e) {
    log('error', `Could not save: ${errorText(e)}`);
    return false;
  }
}

export async function pack() {
  const p = app.get().project;
  if (!p) return;
  if (isDirty(p)) {
    const answer = await choose(
      'Save before packing?',
      'A packed project holds the project as saved. Save first to include the unsaved changes.',
      [
        { label: 'Cancel', value: 'cancel' as const, variant: 'ghost' },
        { label: 'Pack as saved', value: 'as-saved' as const },
        { label: 'Save and pack', value: 'save' as const, variant: 'primary' },
      ],
      'cancel' as const,
    );
    if (answer === 'cancel') return;
    if (answer === 'save' && !(await save())) return;
  }
  const project = app.get().project!;
  const dest = await platform.pickSaveFile('Pack the project into one file', joinPath(parentPath(project.root), `${project.manifest.name}.${PACK_EXTENSION}`), PACK_EXTENSION);
  if (!dest) return;
  try {
    const size = await withBusy('Packing', () => packProject(platform, project, dest));
    log('ok', `Packed into ${dest} (${formatBytes(size)}).`);
  } catch (e) {
    log('error', `Could not pack: ${errorText(e)}`);
  }
}

export async function closeProject(): Promise<boolean> {
  if (!app.get().project) return true;
  if (!(await settleUnsaved('Closing'))) return false;
  app.set({ project: null, selection: null, console: [], play: null });
  clearBoard();
  return true;
}

export function dispatchPanelAction(action: PanelAction) {
  switch (action.type) {
    case 'select':
      app.set({ selection: action.selection });
      break;
    case 'rename-project':
      renameProject(action.name);
      break;
    case 'clear-console':
      app.set({ console: [] });
      break;
    case 'save':
      void save();
      break;
    case 'dock':
      dockPanel(action.panel);
      break;
    case 'set-unit': {
      const p = app.get().project;
      if (p && p.manifest.unit !== action.unit) {
        // The snapping step follows the unit while it is the old unit's default (0.5 cm or 1/8 in).
        const snap = Math.abs(p.manifest.snap - defaultSnap(p.manifest.unit)) < 1e-9 ? defaultSnap(action.unit) : p.manifest.snap;
        app.set({ project: withManifest(p, { ...p.manifest, unit: action.unit, snap }) });
      }
      break;
    }
    case 'set-snap': {
      const p = app.get().project;
      if (p && action.snap > 0 && Number.isFinite(action.snap)) app.set({ project: withManifest(p, { ...p.manifest, snap: action.snap }) });
      break;
    }
    case 'edit':
      edit(action.op);
      break;
    case 'undo':
      undo();
      break;
    case 'redo':
      redo();
      break;
    case 'generate':
      void openGenerator(action.zone);
      break;
    case 'save-layout':
      void saveLayout(action.ids);
      break;
    case 'place-layout':
      placeLayout(action.layout);
      break;
    case 'delete-type':
      void deleteType(action.id);
      break;
    case 'library-add':
      void addToLibrary(action.id);
      break;
    case 'library-take':
      takeFromLibrary(action.file);
      break;
    case 'library-remove':
      void removeFromLibrary(action.file);
      break;
    case 'show':
      editor.set((e) => ({ showRequest: { ids: action.ids, n: (e.showRequest?.n ?? 0) + 1 } }));
      break;
    case 'open-template':
      openTemplate(action.id, action.panel);
      break;
    case 'designer':
      setDesigner(action);
      break;
    case 'import-assets':
      void importAssets();
      break;
    case 'import-csv':
      void importCsv(action.template);
      break;
    case 'delete-thing':
      void deleteThing(action.id);
      break;
    case 'add-kind':
      void addKind();
      break;
    case 'play':
      dispatchPlay(action.action);
      break;
    case 'open-rules':
      openRules(action.path);
      break;
    case 'rules-for':
      openRulesFor(action.owner);
      break;
    case 'new-rules':
      newRulesFile();
      break;
    case 'type-rules':
      typeRules(action.path, action.text, action.visit);
      break;
    case 'set-players': {
      if (app.get().play) {
        log('warn', 'Stop the playtest to change the design.');
        break;
      }
      const p = app.get().project;
      if (p) app.set({ project: withManifest(p, { ...p.manifest, players: readPlayers(action.players) }) });
      break;
    }
  }
}

/** Actions that open a dialog in the main window, which a floating panel's window brings forward. */
export const ASKS_IN_MAIN_WINDOW: ReadonlySet<PanelAction['type']> = new Set(['generate', 'save-layout', 'delete-type', 'library-add', 'library-remove', 'import-assets', 'import-csv', 'delete-thing', 'add-kind']);

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} bytes`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
