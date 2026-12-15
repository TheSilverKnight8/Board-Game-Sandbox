import { bytesToText, textToBytes } from '../platform/bytes';
import { channelTypeJson, nodeTypeJson, readChannelType, readNodeType, readSavedLayout, savedLayoutJson } from './files';
import { formatJson } from './json';
import type { ChannelType, NodeType, SavedLayout } from './model';

/**
 * The app's library (Caleb: saved layouts and path presets are reusable "both" within a
 * project and across projects). Projects keep their own; the library, kept by the app
 * outside any project, holds copies that any project can take in:
 *
 *   <library>/layouts/<name>.json        a saved layout with the types it uses
 *   <library>/channel_types/<name>.json  a path preset (a channel type)
 */

export interface LibraryLayout {
  file: string;
  layout: SavedLayout;
  types: (NodeType | ChannelType)[];
}

export interface LibraryChannelType {
  file: string;
  type: ChannelType;
}

export interface Library {
  layouts: LibraryLayout[];
  channelTypes: LibraryChannelType[];
  /** Library files that could not be read; they are left alone. */
  broken: string[];
}

export const emptyLibrary = (): Library => ({ layouts: [], channelTypes: [], broken: [] });

const nameOf = (id: string) => id.slice(id.indexOf('.') + 1);

export function libraryLayoutFile(layout: SavedLayout): string {
  return `layouts/${nameOf(layout.id)}.json`;
}

export function libraryChannelTypeFile(type: ChannelType): string {
  return `channel_types/${nameOf(type.id)}.json`;
}

export function libraryLayoutBytes(layout: SavedLayout, types: (NodeType | ChannelType)[]): Uint8Array {
  const typeJson = types.map((t) => ('direction' in t ? channelTypeJson(t) : nodeTypeJson(t)));
  return textToBytes(formatJson({ layout: savedLayoutJson(layout), types: typeJson }));
}

export function libraryChannelTypeBytes(type: ChannelType): Uint8Array {
  return textToBytes(formatJson(channelTypeJson(type)));
}

function readType(v: unknown): NodeType | ChannelType | null {
  if (!v || typeof v !== 'object') return null;
  const id = (v as Record<string, unknown>).id;
  const text = JSON.stringify(v);
  try {
    if (typeof id === 'string' && id.startsWith('node_type.')) return readNodeType(text);
    if (typeof id === 'string' && id.startsWith('channel_type.')) return readChannelType(text);
  } catch {
    // A type that cannot be read is left out.
  }
  return null;
}

/** Reads the library from its files (paths relative to the library folder). */
export function readLibrary(entries: { path: string; data: Uint8Array }[]): Library {
  const lib = emptyLibrary();
  for (const { path, data } of entries) {
    try {
      if (/^layouts\/[^/]+\.json$/.test(path)) {
        const o = JSON.parse(bytesToText(data)) as { layout?: unknown; types?: unknown[] };
        const layout = readSavedLayout(JSON.stringify(o.layout));
        const types = (Array.isArray(o.types) ? o.types : []).map(readType).filter((t): t is NodeType | ChannelType => !!t);
        lib.layouts.push({ file: path, layout, types });
      } else if (/^channel_types\/[^/]+\.json$/.test(path)) {
        const t = readType(JSON.parse(bytesToText(data)));
        if (!t || !('direction' in t)) throw new Error('not a channel type');
        lib.channelTypes.push({ file: path, type: t });
      }
    } catch {
      lib.broken.push(path);
    }
  }
  lib.layouts.sort((a, b) => a.layout.name.localeCompare(b.layout.name));
  lib.channelTypes.sort((a, b) => a.type.name.localeCompare(b.type.name));
  return lib;
}
