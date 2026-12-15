import { unzipSync, zipSync, type Zippable } from 'fflate';
import { isHiddenPath } from '../platform/types';
import { MANIFEST_FILE, ProjectError } from './format';

/**
 * A packed project (SPEC: Sharing format) is the project folder as one zip file, under
 * the app's own extension. The manifest comes first; the rest in path order, with a
 * fixed date, so packing the same folder twice gives the same bytes.
 */
export function packFiles(files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const paths = [...files.keys()].filter((p) => !isHiddenPath(p)).sort((a, b) => (a === MANIFEST_FILE ? -1 : b === MANIFEST_FILE ? 1 : a < b ? -1 : a > b ? 1 : 0));
  if (!files.has(MANIFEST_FILE)) throw new ProjectError('There is no manifest to pack.');
  const zippable: Zippable = {};
  const mtime = new Date(2000, 0, 1);
  for (const path of paths) zippable[path] = [files.get(path)!, { mtime, level: path.endsWith('.png') || path.endsWith('.jpg') ? 0 : 6 }];
  return zipSync(zippable);
}

/**
 * The files in a packed project, by path. A zip whose files all sit in one folder (as a
 * Finder-made zip does) is read from inside that folder. Paths that climb out of the
 * project, absolute paths and hidden files are refused or left out.
 */
export function unpackFiles(bytes: Uint8Array): Map<string, Uint8Array> {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new ProjectError('This file is not a packed project (it is not a zip file).');
  }
  const files = new Map<string, Uint8Array>();
  for (const [name, data] of Object.entries(entries)) {
    const path = name.replace(/\\/g, '/');
    if (path.endsWith('/')) continue;
    if (path.startsWith('/') || path.split('/').some((part) => part === '..')) throw new ProjectError(`This packed project holds a file outside its folder (${path}).`);
    if (isHiddenPath(path) || path.startsWith('__MACOSX/')) continue;
    files.set(path, data);
  }
  if (!files.has(MANIFEST_FILE)) {
    const tops = new Set([...files.keys()].map((p) => p.split('/')[0]));
    const [only] = tops;
    if (tops.size === 1 && files.has(`${only}/${MANIFEST_FILE}`)) {
      const inner = new Map<string, Uint8Array>();
      for (const [p, d] of files) inner.set(p.slice(only.length + 1), d);
      return inner;
    }
    throw new ProjectError(`This packed project has no ${MANIFEST_FILE}.`);
  }
  return files;
}

