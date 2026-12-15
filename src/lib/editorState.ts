import { createStore } from './createStore';

/** The board editor's tools (SPEC: draw cells, place nodes on them, draw channels). */
export type Tool = 'select' | 'zone' | 'cell' | 'node' | 'channel';

export interface EditorState {
  tool: Tool;
  /** Snapping on (the toolbar's toggle). Holding Option turns it off for a moment. */
  snap: boolean;
  /** A saved layout being placed on the board, and how far it is turned. */
  placing: { layout: string; degrees: number } | null;
  /** Bumped to ask the canvas to fit the whole board in view. */
  fitRequest: number;
  /** Asks the canvas to bring these into view. */
  showRequest: { ids: string[]; n: number } | null;
  /** The type new nodes and new channels get (the toolbar's pickers). */
  nodeType: string | null;
  channelType: string | null;
}

export const editor = createStore<EditorState>({ tool: 'select', snap: true, placing: null, fitRequest: 0, showRequest: null, nodeType: null, channelType: null });
export const useEditor = editor.use;

export const TOOLS: { tool: Tool; label: string; key: string; hint: string }[] = [
  { tool: 'select', label: 'Select', key: 'V', hint: 'Click to select (inside a zone, the zone); drag a selection to move it, or empty space to select an area. Shift adds.' },
  { tool: 'zone', label: 'Zone', key: 'Z', hint: 'Drag out a zone: a board, a player area, a market.' },
  { tool: 'cell', label: 'Cell', key: 'C', hint: 'Click the corners of a cell, then click the first corner or press Return. Drag to draw a rectangle.' },
  { tool: 'node', label: 'Node', key: 'N', hint: 'Click a cell’s centre, edge or corner to place a node on it, or anywhere in a zone for a free node.' },
  { tool: 'channel', label: 'Channel', key: 'L', hint: 'Drag from a node or a zone to another node or zone.' },
];
