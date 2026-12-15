/** A file read from a folder: its path from that folder (parts joined by `/`) and its bytes. */
export interface FileEntry {
  path: string;
  data: Uint8Array;
}

export interface PathInfo {
  exists: boolean;
  isDir: boolean;
  /** For a folder: it holds nothing but hidden files. */
  isEmpty: boolean;
}

/**
 * What the app needs from the computer. The desktop app (Tauri) works on the Mac's own
 * files and dialogs; in a browser (development and the automated tests) the same calls
 * work on an in-memory set of folders, with in-app pickers. Paths are absolute and use `/`.
 */
export interface Platform {
  readonly kind: 'desktop' | 'browser';
  pickFolder(title: string, startIn?: string): Promise<string | null>;
  pickFile(title: string, extension: string): Promise<string | null>;
  pickSaveFile(title: string, defaultPath: string, extension: string): Promise<string | null>;
  /** Files to bring in, such as images or a CSV table. In a browser, paths separated by line breaks or commas. */
  pickFiles(title: string, filters: { name: string; extensions: string[] }[], multiple?: boolean): Promise<string[]>;
  /** Every file under `root`, hidden files and folders (such as .git) left out, sorted by path. */
  readTree(root: string): Promise<FileEntry[]>;
  readFile(path: string): Promise<Uint8Array>;
  /** Writes a whole file, making its folders first. */
  writeFile(path: string, data: Uint8Array): Promise<void>;
  removeFile(path: string): Promise<void>;
  makeDir(path: string): Promise<void>;
  pathInfo(path: string): Promise<PathInfo>;
  /** Where New project suggests putting a project. */
  defaultLocation(): Promise<string>;
  /** The folder of the app's library (saved layouts and path presets for every project). */
  libraryFolder(): Promise<string>;
}

export function joinPath(...parts: string[]): string {
  const joined = parts
    .filter((p) => p !== '')
    .map((p, i) => (i === 0 ? p.replace(/\/+$/, '') : p.replace(/^\/+|\/+$/g, '')))
    .join('/');
  return joined === '' ? '/' : joined;
}

export function baseName(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  return trimmed.slice(trimmed.lastIndexOf('/') + 1);
}

export function parentPath(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  const i = trimmed.lastIndexOf('/');
  return i <= 0 ? '/' : trimmed.slice(0, i);
}

/** Whether any part of a relative path is hidden (starts with a dot). */
export function isHiddenPath(rel: string): boolean {
  return rel.split('/').some((part) => part.startsWith('.'));
}
