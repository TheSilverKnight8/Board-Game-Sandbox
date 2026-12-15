import { isTauri } from '@tauri-apps/api/core';
import { browserPlatform } from './browser';
import { desktopPlatform } from './desktop';
import type { Platform } from './types';

/** The desktop app's files and dialogs inside Tauri; in-memory ones in a browser. */
export const platform: Platform = isTauri() ? desktopPlatform : browserPlatform;
export const isDesktop = platform.kind === 'desktop';

export * from './types';
export * from './bytes';
