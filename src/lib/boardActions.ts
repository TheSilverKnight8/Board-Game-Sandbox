import { createElement } from 'react';
import { choose, openDialog, promptText } from '../components/dialogs';
import { GridDialog } from '../components/GridDialog';
import { readBoard, writeBoard } from './board/files';
import { libraryChannelTypeBytes, libraryChannelTypeFile, libraryLayoutBytes, libraryLayoutFile, readLibrary } from './board/library';
import { indexOf, parseSeatCopyId, type BoardDoc } from './board/model';
import { applyOp, layoutTypes, OpError, type BoardOp } from './board/ops';
import type { GridSpec } from './board/generate';
import { editor } from './editorState';
import { showPanel } from './layout';
import { joinPath, platform } from './platform';
import { bytesEqual, textToBytes } from './platform/bytes';
import { MANIFEST_FILE, serializeManifest } from './project/format';
import { idKind } from './project/ids';
import type { Project } from './project/project';
import { app, errorText, log, type Selection } from './store';
import { usesOf } from './board/refs';
import { parseCsv } from './things/csv';
import { thingKind } from './things/view';
import { playBack, playForward } from './play/session';
import { ASSET_EXTENSIONS } from './things/model';
import { baseName } from './platform';
import { isRulesPath, rulesOwnerId, rulesPathFor } from './lang/source';

/**
 * Board edits, undo and redo, and the library, for the store. Every edit goes through
 * `edit`: the board changes, its files in the project are rewritten (only those that
 * changed differ), and the old board is kept for undo.
 */

const HISTORY_LIMIT = 200;

function keepSet(): Set<string> {
  return new Set(app.get().boardBroken.map((b) => b.path));
}

/** The project's files with the board written in, and the manifest in its current version. */
function filesFor(p: Project, doc: BoardDoc): Map<string, Uint8Array> {
  const files = writeBoard(p.files, doc, keepSet());
  const manifest = textToBytes(serializeManifest(p.manifest));
  const old = files.get(MANIFEST_FILE);
  if (!old || !bytesEqual(old, manifest)) files.set(MANIFEST_FILE, manifest);
  return files;
}

export function selectionFor(ids: string[], doc: BoardDoc | null = app.get().board): Selection {
  if (ids.length === 0) return null;
  if (ids.length === 1) {
    if (isRulesPath(ids[0])) return { kind: 'rules', path: ids[0] };
    const kind = idKind(ids[0]);
    if (kind === 'node_type' || kind === 'channel_type') return { kind: 'type', id: ids[0] };
    if (kind === 'layout') return { kind: 'layout', id: ids[0] };
    if (kind === 'stage') return { kind: 'stage', id: ids[0] };
    if (kind === 'game_end') return { kind: 'game_end', id: ids[0] };
    if (doc && thingKind(doc, ids[0])) return { kind: 'thing', id: ids[0] };
  }
  return { kind: 'board', ids };
}

/** What an edit selects afterwards: elements of a face for the component editor's edits, else by ID. */
function selectAfter(op: BoardOp, ids: string[], doc: BoardDoc): Selection {
  if ('template' in op && 'face' in op && typeof op.face === 'string') return ids.length ? { kind: 'elements', template: op.template as string, face: op.face, ids } : null;
  return selectionFor(ids, doc);
}

/** Drops what no longer exists from a selection. */
function prune(sel: Selection, doc: BoardDoc): Selection {
  const index = indexOf(doc);
  if (sel?.kind === 'board') {
    const seats = app.get().project?.manifest.players.max ?? 1;
    const ids = sel.ids.filter((id) => {
      if (index.entities.has(id)) return true;
      // A seat's copy of a per-seat zone stays selectable while its zone is per seat and the seat exists.
      const copy = parseSeatCopyId(id);
      const z = copy && index.entities.get(copy.zone);
      return !!copy && z?.kind === 'zone' && z.zone.perSeat && copy.seat >= 2 && copy.seat <= seats;
    });
    if (ids.length === sel.ids.length) return sel;
    return ids.length ? { kind: 'board', ids } : null;
  }
  if (sel?.kind === 'type' && !index.nodeTypes.has(sel.id) && !index.channelTypes.has(sel.id)) return null;
  if (sel?.kind === 'layout' && !doc.layouts.some((l) => l.id === sel.id)) return null;
  if (sel?.kind === 'thing' && !thingKind(doc, sel.id)) return null;
  if (sel?.kind === 'stage' && !index.stages.has(sel.id)) return null;
  if (sel?.kind === 'game_end' && !index.gameEnds.has(sel.id)) return null;
  if (sel?.kind === 'rules' && !doc.rules.some((r) => r.path === sel.path)) return null;
  if (sel?.kind === 'elements') {
    const face = index.templates.get(sel.template)?.faces.find((f) => f.name === sel.face);
    const ids = sel.ids.filter((id) => face?.elements.some((e) => e.id === id));
    if (ids.length === sel.ids.length) return sel;
    return ids.length ? { ...sel, ids } : null;
  }
  return sel;
}

/**
 * Makes a board edit. Returns false when it could not be made (the console says why).
 * Edits given the same `run` one after another make one undo step (typing in a rules file).
 */
export function edit(op: BoardOp, run?: string): boolean {
  const s = app.get();
  if (!s.project || !s.board) return false;
  if (s.play) {
    log('warn', 'Stop the playtest to change the design.');
    return false;
  }
  let r;
  try {
    r = applyOp(s.board, op);
  } catch (e) {
    log('warn', errorText(e));
    if (!(e instanceof OpError)) console.error(e);
    return false;
  }
  if (r.doc === s.board) {
    if (r.select) app.set({ selection: selectAfter(op, r.select, r.doc) });
    if (r.message) log(r.tone ?? 'info', r.message);
    return true;
  }
  app.set({
    board: r.doc,
    project: { ...s.project, files: filesFor(s.project, r.doc) },
    history: run && s.history.run === run && s.history.future.length === 0 ? { ...s.history } : { past: [...s.history.past, s.board].slice(-HISTORY_LIMIT), future: [], ...(run ? { run } : {}) },
    selection: r.select ? selectAfter(op, r.select, r.doc) : prune(s.selection, r.doc),
    designer: settleDesigner(s.designer, r.doc, op),
    rulesOpen: settleRules(s.rulesOpen, r.doc, op, r.select),
  });
  if (r.message) log(r.tone ?? 'ok', r.message);
  return true;
}

function travel(back: boolean) {
  const s = app.get();
  if (!s.project || !s.board) return;
  const from = back ? s.history.past : s.history.future;
  if (from.length === 0) return;
  const doc = from[from.length - 1];
  const rest = from.slice(0, -1);
  app.set({
    board: doc,
    project: { ...s.project, files: filesFor(s.project, doc) },
    history: back ? { past: rest, future: [...s.history.future, s.board] } : { past: [...s.history.past, s.board], future: rest },
    selection: prune(s.selection, doc),
    designer: settleDesigner(s.designer, doc),
    rulesOpen: settleRules(s.rulesOpen, doc),
  });
}

/** Keeps the Rules tab on a file that exists: a renamed file is followed, also when what it is written on is renamed. */
function settleRules(open: string | null, doc: BoardDoc, op?: BoardOp, select?: string[]): string | null {
  if (!open || doc.rules.some((r) => r.path === open)) return open;
  if (op?.op === 'rename-rules' && op.path === open) return select?.find(isRulesPath) ?? null;
  if (op?.op === 'rename' && rulesOwnerId(open) === op.from) {
    const moved = rulesPathFor(op.to);
    if (doc.rules.some((r) => r.path === moved)) return moved;
  }
  return null;
}

/** Opens a rules file in the Rules tab, and selects it. */
export function openRules(path: string) {
  const s = app.get();
  if (!s.board?.rules.some((r) => r.path === path)) return;
  app.set({ rulesOpen: path, selection: { kind: 'rules', path } });
  showPanel('rules', 300);
}

/** Opens the rules written on a stage, type, template or component, making the file when there is none. */
export function openRulesFor(owner: string) {
  const path = rulesPathFor(owner);
  if (!app.get().board?.rules.some((r) => r.path === path) && !edit({ op: 'add-rules', owner })) return;
  openRules(path);
}

/** A new file of the game's own rules. */
export function newRulesFile() {
  const before = new Set(app.get().board?.rules.map((r) => r.path));
  if (!edit({ op: 'add-rules', name: 'Rules' })) return;
  const added = app.get().board?.rules.find((r) => !before.has(r.path));
  if (added) openRules(added.path);
}

/** Text typed in the Rules tab: one visit to a file is one undo step. */
export function typeRules(path: string, text: string, visit: number) {
  const f = app.get().board?.rules.find((r) => r.path === path);
  if (!f || f.text === text) return;
  edit({ op: 'set-rules', path, text }, `rules:${path}:${visit}`);
}

/**
 * Keeps the component editor on something that exists: a renamed template or face is
 * followed, and one that went gives way to the first there is.
 */
function settleDesigner(d: AppStateDesigner, doc: BoardDoc, op?: BoardOp): AppStateDesigner {
  let { template, face, preview } = d;
  if (op?.op === 'rename' && op.from === template) template = op.to;
  if (op?.op === 'rename' && op.from === preview) preview = op.to;
  if (op?.op === 'set-face' && op.template === template && op.face === face && op.name?.trim()) face = op.name.trim();
  if (op?.op === 'add-template' || op?.op === 'duplicate-template') {
    const added = doc.templates.find((t) => !app.get().board?.templates.some((x) => x.id === t.id));
    if (added) template = added.id;
  }
  const t = doc.templates.find((x) => x.id === template) ?? (template ? null : doc.templates[0]) ?? null;
  const tt = t ?? doc.templates[0] ?? null;
  template = tt?.id ?? null;
  if (op?.op === 'add-face' && op.template === template && tt) face = tt.faces[tt.faces.length - 1].name;
  if (!tt?.faces.some((f) => f.name === face)) face = tt?.faces[0]?.name ?? null;
  if (preview && !tt?.components.some((c) => c.id === preview)) preview = tt?.components[0]?.id ?? null;
  if (template === d.template && face === d.face && preview === d.preview) return d;
  return { template, face, preview };
}

type AppStateDesigner = ReturnType<typeof app.get>['designer'];

/** Opens a template in the component editor or the data table. */
export function openTemplate(id: string, panel: 'designer' | 'table') {
  const s = app.get();
  const t = s.board?.templates.find((x) => x.id === id);
  if (!t) return;
  const face = s.designer.template === id && t.faces.some((f) => f.name === s.designer.face) ? s.designer.face : t.faces[0].name;
  const preview = s.designer.template === id ? s.designer.preview : (t.components[0]?.id ?? null);
  app.set({ designer: { template: id, face, preview } });
  showPanel(panel, panel === 'designer' ? 380 : 300);
}

export function setDesigner(patch: { template?: string | null; face?: string | null; preview?: string | null }) {
  const s = app.get();
  if (!s.board) return;
  const next = { ...s.designer, ...patch };
  if (patch.template !== undefined && patch.template !== s.designer.template) {
    const t = s.board.templates.find((x) => x.id === patch.template);
    next.face = patch.face ?? t?.faces[0]?.name ?? null;
    next.preview = patch.preview ?? t?.components[0]?.id ?? null;
  }
  app.set({ designer: settleDesigner(next, s.board) });
}

/** Cmd+Z and Shift+Cmd+Z: board edits, or in a playtest the log (Caleb: Cmd+Z steps back). */
export const undo = () => (app.get().play ? playBack() : travel(true));
export const redo = () => (app.get().play ? playForward() : travel(false));

/** Reads the board of a project that has just opened, and reports files that could not be read. */
export function loadBoard(project: Project) {
  const { doc, broken, warnings } = readBoard(project.files);
  app.set({ board: doc, boardBroken: broken, history: { past: [], future: [] }, designer: settleDesigner({ template: null, face: null, preview: null }, doc), rulesOpen: null });
  for (const b of broken) log('warn', `${b.path} could not be read and is left as it is: ${b.problem}`);
  for (const w of warnings) log('warn', w);
  editor.set((e) => ({ placing: null, tool: 'select', fitRequest: e.fitRequest + 1 }));
}

export function clearBoard() {
  app.set({ board: null, boardBroken: [], history: { past: [], future: [] }, designer: { template: null, face: null, preview: null }, rulesOpen: null });
  editor.set({ placing: null, tool: 'select' });
}

// ---------------------------------------------------------------------------------
// Things that ask first

export async function openGenerator(zoneId: string) {
  const s = app.get();
  const zone = s.board?.zones.find((z) => z.id === zoneId);
  if (!s.project || !s.board || !zone) return;
  const spec = await openDialog<GridSpec>((close) =>
    createElement(GridDialog, { zone, unit: s.project!.manifest.unit, nodeTypes: s.board!.nodeTypes, channelTypes: s.board!.channelTypes, close }),
  );
  if (spec) edit({ op: 'generate', zone: zoneId, spec });
}

export async function saveLayout(ids: string[]) {
  const name = await promptText('Save as a layout', 'Layout name', 'Saved layout', 'Save');
  if (name && name.trim()) edit({ op: 'save-layout', ids, name });
}

export function placeLayout(layout: string) {
  editor.set({ placing: { layout, degrees: 0 }, tool: 'select' });
  log('info', 'Click in a zone to place the layout. [ and ] turn it; Escape stops.');
}

export async function deleteType(id: string) {
  const s = app.get();
  if (!s.board) return;
  const index = indexOf(s.board);
  const type = index.nodeTypes.get(id) ?? index.channelTypes.get(id);
  if (!type) return;
  const uses = s.board.zones.reduce((n, z) => n + z.nodes.filter((x) => x.type === id).length + z.channels.filter((x) => x.type === id).length, 0);
  if (uses > 0) {
    const ok = await choose(
      `Delete “${type.name}”?`,
      `${uses} ${uses === 1 ? 'thing uses' : 'things use'} this type. They will have no type.`,
      [
        { label: 'Cancel', value: false, variant: 'ghost' },
        { label: 'Delete', value: true, variant: 'danger' },
      ],
      false,
    );
    if (!ok) return;
  }
  edit({ op: 'delete-type', id });
}

/** Imports image, font and sound files into assets/ (SPEC: Assets). */
export async function importAssets() {
  const s = app.get();
  if (!s.project || !s.board) return;
  const exts = [...ASSET_EXTENSIONS.image, ...ASSET_EXTENSIONS.font, ...ASSET_EXTENSIONS.sound];
  const paths = await platform.pickFiles('Import assets', [{ name: 'Images, fonts and sounds', extensions: exts }]);
  if (!paths.length) return;
  try {
    const files = await Promise.all(paths.map(async (path) => ({ name: baseName(path), data: await platform.readFile(path) })));
    edit({ op: 'import-assets', files });
  } catch (e) {
    log('error', `Could not import: ${errorText(e)}`);
  }
}

/** Imports a CSV file into a template's data table (SPEC: data tables support CSV import). */
export async function importCsv(template: string) {
  const [path] = await platform.pickFiles('Import a CSV file', [{ name: 'CSV', extensions: ['csv', 'txt', 'tsv'] }], false);
  if (!path) return;
  try {
    const rows = parseCsv(new TextDecoder().decode(await platform.readFile(path)));
    edit({ op: 'import-table', template, rows });
  } catch (e) {
    log('error', `Could not import ${baseName(path)}: ${errorText(e)}`);
  }
}

/** Deletes a kind, template, component, resource or asset, asking first when something uses it. */
export async function deleteThing(id: string) {
  const s = app.get();
  if (!s.board) return;
  const what = thingKind(s.board, id);
  if (!what) return;
  const index = indexOf(s.board);
  let message: string | null = null;
  if (what === 'template') {
    const t = index.templates.get(id)!;
    const placed = t.components.reduce((n, c) => n + usesOf(s.board!, c.id), usesOf(s.board, id));
    if (t.components.length || placed) message = `Its ${t.components.length} ${t.components.length === 1 ? 'component goes' : 'components go'} with it${placed ? `, and ${placed} ${placed === 1 ? 'place that uses them is' : 'places that use them are'} cleared` : ''}.`;
  } else if (what !== 'kind') {
    const uses = usesOf(s.board, id);
    if (uses) message = `${uses} ${uses === 1 ? 'place uses' : 'places use'} it. ${what === 'asset' ? 'They will show no art.' : 'They will be cleared.'}`;
  }
  if (message) {
    const name = what === 'component' ? index.components.get(id)!.component.name : what === 'template' ? index.templates.get(id)!.name : what === 'resource' ? index.resources.get(id)!.name : id;
    const ok = await choose(
      `Delete “${name || id}”?`,
      message,
      [
        { label: 'Cancel', value: false, variant: 'ghost' },
        { label: 'Delete', value: true, variant: 'danger' },
      ],
      false,
    );
    if (!ok) return;
  }
  const op: BoardOp =
    what === 'kind' ? { op: 'delete-kind', id } : what === 'template' ? { op: 'delete-template', id } : what === 'component' ? { op: 'delete-components', ids: [id] } : what === 'resource' ? { op: 'delete-resource', id } : { op: 'delete-asset', id };
  edit(op);
}

export async function addKind() {
  const name = await promptText('A kind of your own', 'Kind name', 'Ship', 'Add');
  if (name && name.trim()) edit({ op: 'add-kind', name });
}

// ---------------------------------------------------------------------------------
// The library

export async function loadLibrary() {
  try {
    const root = await platform.libraryFolder();
    const info = await platform.pathInfo(root);
    const entries = info.isDir ? await platform.readTree(root) : [];
    const library = readLibrary(entries);
    app.set({ library });
    for (const f of library.broken) log('warn', `The library file ${f} could not be read and is left as it is.`);
  } catch (e) {
    log('warn', `Could not read the library: ${errorText(e)}`);
  }
}

/** Copies a saved layout or a channel type (a path preset) from the project into the library. */
export async function addToLibrary(id: string) {
  const s = app.get();
  if (!s.board) return;
  const root = await platform.libraryFolder();
  let file: string;
  let bytes: Uint8Array;
  let name: string;
  const layout = s.board.layouts.find((l) => l.id === id);
  const type = indexOf(s.board).channelTypes.get(id);
  if (layout) {
    file = libraryLayoutFile(layout);
    bytes = libraryLayoutBytes(layout, layoutTypes(s.board, layout));
    name = layout.name;
  } else if (type) {
    file = libraryChannelTypeFile(type);
    bytes = libraryChannelTypeBytes(type);
    name = type.name;
  } else return;
  const there = s.library.layouts.some((l) => l.file === file) || s.library.channelTypes.some((t) => t.file === file);
  if (there) {
    const ok = await choose(
      'Replace it in the library?',
      `The library already has ${file}. Replacing it changes it for every project that takes it in from now on.`,
      [
        { label: 'Cancel', value: false, variant: 'ghost' },
        { label: 'Replace', value: true, variant: 'primary' },
      ],
      false,
    );
    if (!ok) return;
  }
  try {
    await platform.writeFile(joinPath(root, file), bytes);
    await loadLibrary();
    log('ok', `Copied “${name}” to the library.`);
  } catch (e) {
    log('error', `Could not copy to the library: ${errorText(e)}`);
  }
}

/** Copies a library entry into the project. */
export function takeFromLibrary(file: string) {
  const lib = app.get().library;
  const layout = lib.layouts.find((l) => l.file === file);
  const type = lib.channelTypes.find((t) => t.file === file);
  if (layout) edit({ op: 'import-layout', layout: layout.layout, types: layout.types });
  else if (type) edit({ op: 'import-channel-type', type: type.type });
}

export async function removeFromLibrary(file: string) {
  const ok = await choose(
    'Remove it from the library?',
    `${file} goes from the library. Projects that already took it in keep their copies.`,
    [
      { label: 'Cancel', value: false, variant: 'ghost' },
      { label: 'Remove', value: true, variant: 'danger' },
    ],
    false,
  );
  if (!ok) return;
  try {
    await platform.removeFile(joinPath(await platform.libraryFolder(), file));
    if (app.get().selection?.kind === 'library') app.set({ selection: null });
    await loadLibrary();
    log('ok', `Removed ${file} from the library.`);
  } catch (e) {
    log('error', `Could not remove it: ${errorText(e)}`);
  }
}
