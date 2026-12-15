import { promptPath } from '../../components/dialogs';
import { isHiddenPath, parentPath, type FileEntry, type Platform } from './types';

/**
 * Folders and files kept in memory, for running the app in a browser (development and
 * the automated tests). Pickers ask for a path in an in-app dialog. Nothing outlives
 * the page.
 */
export class MemoryDisk {
  files = new Map<string, Uint8Array>();
  dirs = new Set<string>(['/']);

  private addDirs(path: string) {
    let p = path;
    while (p !== '/' && !this.dirs.has(p)) {
      this.dirs.add(p);
      p = parentPath(p);
    }
  }

  write(path: string, data: Uint8Array) {
    if (this.dirs.has(path)) throw new Error(`${path} is a folder`);
    this.addDirs(parentPath(path));
    this.files.set(path, new Uint8Array(data));
  }

  /** Files under a folder, with paths from it. */
  under(root: string): FileEntry[] {
    const prefix = root.endsWith('/') ? root : root + '/';
    const out: FileEntry[] = [];
    for (const [path, data] of this.files) {
      if (!path.startsWith(prefix)) continue;
      const rel = path.slice(prefix.length);
      if (!isHiddenPath(rel)) out.push({ path: rel, data: new Uint8Array(data) });
    }
    return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  }
}

export const memoryDisk = new MemoryDisk();

export const browserPlatform: Platform = {
  kind: 'browser',

  pickFolder: (title, startIn) => promptPath(title, startIn ?? '/Projects'),
  pickFile: (title, extension) => promptPath(title, `/Projects/game.${extension}`),
  pickSaveFile: (title, defaultPath) => promptPath(title, defaultPath),
  async pickFiles(title, _filters, multiple = true) {
    const answer = await promptPath(title, '/Projects/');
    if (!answer) return [];
    const paths = answer
      .split(/[\n,]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    return multiple ? paths : paths.slice(0, 1);
  },

  async readTree(root) {
    if (!memoryDisk.dirs.has(root)) throw new Error(`Could not read ${root}: no such folder`);
    return memoryDisk.under(root);
  },

  async readFile(path) {
    const data = memoryDisk.files.get(path);
    if (!data) throw new Error(`Could not read ${path}: no such file`);
    return new Uint8Array(data);
  },

  async writeFile(path, data) {
    memoryDisk.write(path, data);
  },

  async removeFile(path) {
    memoryDisk.files.delete(path);
  },

  async makeDir(path) {
    memoryDisk.dirs.add(path);
    let p = parentPath(path);
    while (p !== '/' && !memoryDisk.dirs.has(p)) {
      memoryDisk.dirs.add(p);
      p = parentPath(p);
    }
  },

  async pathInfo(path) {
    const isDir = memoryDisk.dirs.has(path);
    const exists = isDir || memoryDisk.files.has(path);
    const prefix = path.endsWith('/') ? path : path + '/';
    const isEmpty =
      isDir &&
      ![...memoryDisk.files.keys()].some((f) => f.startsWith(prefix) && !isHiddenPath(f.slice(prefix.length))) &&
      ![...memoryDisk.dirs].some((d) => d.startsWith(prefix) && !isHiddenPath(d.slice(prefix.length)));
    return { exists, isDir, isEmpty };
  },

  async defaultLocation() {
    return '/Projects';
  },

  async libraryFolder() {
    return '/Library/Board Game Design Sandbox/library';
  },
};
