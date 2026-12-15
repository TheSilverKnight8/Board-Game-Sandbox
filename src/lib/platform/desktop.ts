import { invoke } from '@tauri-apps/api/core';
import { appDataDir, documentDir, homeDir, join } from '@tauri-apps/api/path';
import { open, save } from '@tauri-apps/plugin-dialog';
import { base64ToBytes, bytesToBase64 } from './bytes';
import type { FileEntry, PathInfo, Platform } from './types';

/** The Mac's files and dialogs, through the app's native side (src-tauri/src/lib.rs). */
export const desktopPlatform: Platform = {
  kind: 'desktop',

  async pickFolder(title, startIn) {
    const picked = await open({ directory: true, multiple: false, title, defaultPath: startIn, canCreateDirectories: true });
    return typeof picked === 'string' ? picked : null;
  },

  async pickFile(title, extension) {
    const picked = await open({ directory: false, multiple: false, title, filters: [{ name: 'Packed project', extensions: [extension] }] });
    return typeof picked === 'string' ? picked : null;
  },

  async pickFiles(title, filters, multiple = true) {
    const picked = await open({ directory: false, multiple, title, filters });
    if (!picked) return [];
    return Array.isArray(picked) ? picked : [picked];
  },

  async pickSaveFile(title, defaultPath, extension) {
    const picked = await save({ title, defaultPath, filters: [{ name: 'Packed project', extensions: [extension] }] });
    return picked ?? null;
  },

  async readTree(root) {
    const files = await invoke<{ path: string; data: string }[]>('read_tree', { root });
    return files.map((f): FileEntry => ({ path: f.path, data: base64ToBytes(f.data) }));
  },

  async readFile(path) {
    return base64ToBytes(await invoke<string>('read_file', { path }));
  },

  async writeFile(path, data) {
    await invoke('write_file', { path, data: bytesToBase64(data) });
  },

  async removeFile(path) {
    await invoke('remove_file', { path });
  },

  async makeDir(path) {
    await invoke('make_dir', { path });
  },

  async pathInfo(path) {
    const info = await invoke<{ exists: boolean; is_dir: boolean; is_empty: boolean }>('path_info', { path });
    return { exists: info.exists, isDir: info.is_dir, isEmpty: info.is_empty } satisfies PathInfo;
  },

  async defaultLocation() {
    // Documents, or the home folder if the system does not say where Documents is.
    return documentDir().catch(() => homeDir());
  },

  async libraryFolder() {
    // ~/Library/Application Support/com.croswellindustries.boardgamedesignsandbox/library
    return join(await appDataDir(), 'library');
  },
};
