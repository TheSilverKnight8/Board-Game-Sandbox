import { bytesEqual, bytesToText, joinPath, textToBytes, type Platform } from '../platform';
import { FOLDERS, MANIFEST_FILE, ProjectError, newManifest, parseManifest, safeFolderName, serializeManifest, type Manifest } from './format';
import type { Unit } from '../board/units';
import { packFiles, unpackFiles } from './pack';

/**
 * An open project. `files` is every file as it stands in the editor; `saved` is every
 * file as last read from or written to the folder. Saving (Cmd+S) writes the files that
 * differ and deletes the ones that went, and nothing else, so git sees only real changes.
 */
export interface Project {
  root: string;
  manifest: Manifest;
  files: ReadonlyMap<string, Uint8Array>;
  saved: ReadonlyMap<string, Uint8Array>;
}

export function pendingChanges(p: Project): { write: string[]; remove: string[] } {
  const write = [...p.files].filter(([path, data]) => !p.saved.has(path) || !bytesEqual(p.saved.get(path)!, data)).map(([path]) => path);
  const remove = [...p.saved.keys()].filter((path) => !p.files.has(path));
  return { write: write.sort(), remove: remove.sort() };
}

export function isDirty(p: Project): boolean {
  const { write, remove } = pendingChanges(p);
  return write.length > 0 || remove.length > 0;
}

export function withManifest(p: Project, manifest: Manifest): Project {
  const files = new Map(p.files);
  files.set(MANIFEST_FILE, textToBytes(serializeManifest(manifest)));
  return { ...p, manifest, files };
}

function fromFiles(root: string, files: Map<string, Uint8Array>): Project {
  const manifestBytes = files.get(MANIFEST_FILE);
  if (!manifestBytes) throw new ProjectError(`This folder is not a project: it has no ${MANIFEST_FILE}.`);
  const manifest = parseManifest(bytesToText(manifestBytes));
  return { root, manifest, files, saved: new Map(files) };
}

/** Makes a new project in a new folder named after the game, inside `parent`. */
export async function createProject(platform: Platform, parent: string, name: string, unit: Unit = 'cm'): Promise<Project> {
  const manifest = newManifest(name, unit);
  const root = joinPath(parent, safeFolderName(manifest.name));
  const info = await platform.pathInfo(root);
  if (info.exists && !(info.isDir && info.isEmpty)) throw new ProjectError(`${root} already exists. Choose another name or location.`);
  const manifestBytes = textToBytes(serializeManifest(manifest));
  await platform.writeFile(joinPath(root, MANIFEST_FILE), manifestBytes);
  for (const f of FOLDERS) await platform.makeDir(joinPath(root, f.folder));
  const files = new Map([[MANIFEST_FILE, manifestBytes]]);
  return { root, manifest, files, saved: new Map(files) };
}

export async function openProject(platform: Platform, root: string): Promise<Project> {
  const info = await platform.pathInfo(root);
  if (!info.isDir) throw new ProjectError(`${root} is not a folder.`);
  const entries = await platform.readTree(root);
  return fromFiles(root, new Map(entries.map((e) => [e.path, e.data])));
}

/** Writes what changed. Returns the project as saved. */
export async function saveProject(platform: Platform, p: Project): Promise<{ project: Project; written: number; removed: number }> {
  const { write, remove } = pendingChanges(p);
  for (const path of write) await platform.writeFile(joinPath(p.root, path), p.files.get(path)!);
  for (const path of remove) await platform.removeFile(joinPath(p.root, path));
  return { project: { ...p, saved: new Map(p.files) }, written: write.length, removed: remove.length };
}

/** Packs the project as saved into one file. */
export async function packProject(platform: Platform, p: Project, dest: string): Promise<number> {
  const bytes = packFiles(p.saved);
  await platform.writeFile(dest, bytes);
  return bytes.length;
}

/**
 * Unpacks a packed project into a new folder inside `parent`, named after the game
 * ("Name 2" and so on when that is taken). Returns the new folder.
 */
export async function unpackProject(platform: Platform, packedPath: string, parent: string): Promise<string> {
  const files = unpackFiles(await platform.readFile(packedPath));
  const manifest = parseManifest(bytesToText(files.get(MANIFEST_FILE)!));
  const base = safeFolderName(manifest.name);
  let root = joinPath(parent, base);
  for (let n = 2; ; n++) {
    const info = await platform.pathInfo(root);
    if (!info.exists || (info.isDir && info.isEmpty)) break;
    root = joinPath(parent, `${base} ${n}`);
  }
  for (const [path, data] of files) await platform.writeFile(joinPath(root, path), data);
  return root;
}
