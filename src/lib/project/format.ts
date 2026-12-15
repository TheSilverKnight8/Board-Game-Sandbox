/**
 * The project folder (SPEC: Project files and assets): a manifest file, then a folder
 * for each kind of content. Data files are JSON, rules are script files, data tables
 * are CSV. Stage 1 sets up the folders; later stages fill them.
 */

export const PROJECT_FORMAT = 'board-game-design-sandbox';

/**
 * The manifest's format version. Changing what a project folder holds means raising
 * this and teaching `upgradeManifest` to bring older projects forward. Never break an
 * older project.
 */
export const FORMAT_VERSION = 1;

export const MANIFEST_FILE = 'manifest.json';

export type FolderKey = 'boards' | 'types' | 'templates' | 'rules' | 'tables' | 'assets';

export interface FolderSpec {
  key: FolderKey;
  /** The folder's name inside the project. */
  folder: string;
  label: string;
  /** What goes in it, in the words of the spec. */
  holds: string;
  /** The stage that starts filling it. */
  stage: number;
}

export const FOLDERS: readonly FolderSpec[] = [
  { key: 'boards', folder: 'boards', label: 'Boards', holds: 'Boards: zones, cells, nodes and channels (data files)', stage: 2 },
  { key: 'types', folder: 'types', label: 'Types', holds: 'Node and channel types (data files)', stage: 2 },
  { key: 'templates', folder: 'templates', label: 'Templates', holds: 'Component templates (data files)', stage: 3 },
  { key: 'rules', folder: 'rules', label: 'Rules', holds: 'Rules (script files)', stage: 5 },
  { key: 'tables', folder: 'tables', label: 'Data tables', holds: 'Data tables (CSV)', stage: 3 },
  { key: 'assets', folder: 'assets', label: 'Assets', holds: 'Images, fonts and sounds', stage: 3 },
];

export interface Manifest {
  format: typeof PROJECT_FORMAT;
  version: number;
  /** The game's name. */
  name: string;
}

export class ProjectError extends Error {}

export function newManifest(name: string): Manifest {
  return { format: PROJECT_FORMAT, version: FORMAT_VERSION, name: name.trim() || 'Untitled game' };
}

/** The manifest as saved: fixed key order and a final newline, so git diffs stay small. */
export function serializeManifest(m: Manifest): string {
  return JSON.stringify({ format: m.format, version: m.version, name: m.name }, null, 2) + '\n';
}

/** Reads a manifest, defensively. Older versions are brought forward; newer ones are refused. */
export function parseManifest(text: string): Manifest {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ProjectError(`${MANIFEST_FILE} is not valid JSON.`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ProjectError(`${MANIFEST_FILE} does not hold a project.`);
  const obj = raw as Record<string, unknown>;
  if (obj.format !== PROJECT_FORMAT) throw new ProjectError(`${MANIFEST_FILE} is not a Board Game Design Sandbox project.`);
  const version = obj.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new ProjectError(`${MANIFEST_FILE} has no valid version.`);
  if (version > FORMAT_VERSION)
    throw new ProjectError(`This project was saved by a newer version of the app (format ${version}). Update the app to open it.`);
  return upgradeManifest(obj, version);
}

/** Brings a manifest of any older version up to FORMAT_VERSION. Version 1 is the first. */
function upgradeManifest(obj: Record<string, unknown>, _version: number): Manifest {
  const name = typeof obj.name === 'string' && obj.name.trim() !== '' ? obj.name : 'Untitled game';
  return { format: PROJECT_FORMAT, version: FORMAT_VERSION, name };
}

/** Which of the project's folders a file is in, if any. */
export function folderOf(path: string): FolderSpec | undefined {
  const top = path.split('/')[0];
  return FOLDERS.find((f) => f.folder === top && path.length > top.length);
}

/** A folder name made from a game's name: no slashes, colons or leading dots. */
export function safeFolderName(name: string): string {
  const cleaned = name
    .replace(/[/\\:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/^\.+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 120) || 'Untitled game';
}
