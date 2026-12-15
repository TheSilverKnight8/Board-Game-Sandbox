import { centroid, edgeMidpoint, pointInPolygon, ptKey, rectContains, type Pt, type Rect } from './geometry';

/**
 * The board (SPEC: Board model). A board is a web of nodes that things are placed on and
 * travel between: zones are the top-level areas, every zone contains nodes, channels
 * connect nodes and zones, and cells (polygons of any shape) are laid out first, with
 * nodes on their centres, edges or corners, or standing free (Caleb: cells optional).
 *
 * All the zones lie on one table, at their physical size, in millimetres.
 *
 * What the player sees is stored apart from the logical layout the engine works with
 * (`files.ts` writes each zone as two files). In memory both live together here.
 */

export interface Zone {
  id: string;
  name: string;
  /** Where the zone lies on the table, and its physical size. */
  rect: Rect;
  cells: Cell[];
  nodes: BoardNode[];
  /** Channels that start in this zone: from one of its nodes, or from the zone itself. */
  channels: Channel[];
}

export interface Cell {
  id: string;
  points: Pt[];
  /** The cell's colour as players see it; null takes its centre node's type colour. */
  fill: string | null;
}

/** Where a node sits: on a cell's centre, edge or corner (which follow the cell), or free. */
export type Anchor =
  | { at: 'free'; pos: Pt }
  | { at: 'center'; cell: string }
  | { at: 'edge'; cell: string; index: number }
  | { at: 'vertex'; cell: string; index: number };

export interface BoardNode {
  id: string;
  name: string;
  type: string | null;
  anchor: Anchor;
}

export interface Channel {
  id: string;
  type: string | null;
  /** A node's ID or a zone's ID (Caleb: zones can be endpoints too). */
  from: string;
  to: string;
  /** Whether players see it drawn. A hidden channel is still in the logical layout. */
  shown: boolean;
}

export interface NodeType {
  id: string;
  name: string;
  color: string;
}

export type Direction = 'two_way' | 'one_way';
export type Angle = 'any' | 'orthogonal' | 'diagonal';

/** A path type (SPEC: a type sets its direction, one-way, or orthogonal versus diagonal). */
export interface ChannelType {
  id: string;
  name: string;
  color: string;
  direction: Direction;
  angle: Angle;
}

/** Cells, nodes and channels saved for reuse (SPEC: a cell layout with its nodes can be saved as a reusable configuration). */
export interface SavedLayout {
  id: string;
  name: string;
  /** Points are relative to the layout's middle. Keys are local to the layout. */
  cells: { key: string; points: Pt[]; fill: string | null }[];
  nodes: { key: string; name: string; type: string | null; anchor: Anchor }[];
  channels: { key: string; type: string | null; from: string; to: string; shown: boolean }[];
}

export interface BoardDoc {
  zones: Zone[];
  nodeTypes: NodeType[];
  channelTypes: ChannelType[];
  layouts: SavedLayout[];
  /** IDs named by board files that could not be read, so nothing new takes their file names. */
  reserved: string[];
}

export const emptyBoard = (): BoardDoc => ({ zones: [], nodeTypes: [], channelTypes: [], layouts: [], reserved: [] });

export type EntityKind = 'zone' | 'cell' | 'node' | 'channel';

export type Entity =
  | { kind: 'zone'; zone: Zone }
  | { kind: 'cell'; zone: Zone; cell: Cell }
  | { kind: 'node'; zone: Zone; node: BoardNode }
  | { kind: 'channel'; zone: Zone; channel: Channel };

export interface BoardIndex {
  entities: Map<string, Entity>;
  nodeTypes: Map<string, NodeType>;
  channelTypes: Map<string, ChannelType>;
  /** Every ID in use in the board: zones, cells, nodes, channels, types and saved layouts. */
  ids: Set<string>;
}

const indexes = new WeakMap<BoardDoc, BoardIndex>();

export function indexOf(doc: BoardDoc): BoardIndex {
  const cached = indexes.get(doc);
  if (cached) return cached;
  const entities = new Map<string, Entity>();
  for (const zone of doc.zones) {
    entities.set(zone.id, { kind: 'zone', zone });
    for (const cell of zone.cells) entities.set(cell.id, { kind: 'cell', zone, cell });
    for (const node of zone.nodes) entities.set(node.id, { kind: 'node', zone, node });
    for (const channel of zone.channels) entities.set(channel.id, { kind: 'channel', zone, channel });
  }
  const nodeTypes = new Map(doc.nodeTypes.map((t) => [t.id, t]));
  const channelTypes = new Map(doc.channelTypes.map((t) => [t.id, t]));
  const ids = new Set<string>([...entities.keys(), ...nodeTypes.keys(), ...channelTypes.keys(), ...doc.layouts.map((l) => l.id), ...doc.reserved]);
  const index = { entities, nodeTypes, channelTypes, ids };
  indexes.set(doc, index);
  return index;
}

export function findCell(zone: Zone, id: string): Cell | undefined {
  return zone.cells.find((c) => c.id === id);
}

/** Where a node is on the table. */
export function anchorPos(anchor: Anchor, cells: (id: string) => { points: Pt[] } | undefined): Pt {
  if (anchor.at === 'free') return anchor.pos;
  const cell = cells(anchor.cell);
  if (!cell || cell.points.length === 0) return [0, 0];
  if (anchor.at === 'center') return centroid(cell.points);
  if (anchor.at === 'edge') return edgeMidpoint(cell.points, anchor.index % cell.points.length);
  return cell.points[anchor.index % cell.points.length];
}

export function nodePos(zone: Zone, node: BoardNode): Pt {
  return anchorPos(node.anchor, (id) => findCell(zone, id));
}

/** Where a channel's end is: a node's position, or the middle of a zone. */
export function endpointPos(doc: BoardDoc, id: string): Pt | null {
  const e = indexOf(doc).entities.get(id);
  if (!e) return null;
  if (e.kind === 'node') return nodePos(e.zone, e.node);
  if (e.kind === 'zone') return [e.zone.rect.x + e.zone.rect.w / 2, e.zone.rect.y + e.zone.rect.h / 2];
  return null;
}

/**
 * The cells a node is on, for the logical layout: its own cell, and every other cell of
 * its zone that shares the same corner or edge; a free node is on the cells it lies in.
 */
export function nodeCells(zone: Zone, node: BoardNode): string[] {
  const a = node.anchor;
  if (a.at === 'center') return [a.cell];
  const pos = nodePos(zone, node);
  if (a.at === 'free') return zone.cells.filter((c) => c.points.length >= 3 && pointInPolygon(pos, c.points)).map((c) => c.id);
  const key = ptKey(pos);
  const out: string[] = [];
  for (const c of zone.cells) {
    const hit = a.at === 'vertex' ? c.points.some((p) => ptKey(p) === key) : c.points.some((_, i) => ptKey(edgeMidpoint(c.points, i)) === key);
    if (hit) out.push(c.id);
  }
  if (!out.includes(a.cell)) out.unshift(a.cell);
  return out;
}

/** The zone that a point on the table lies in (the last drawn wins where zones overlap). */
export function zoneAt(doc: BoardDoc, p: Pt): Zone | undefined {
  for (let i = doc.zones.length - 1; i >= 0; i--) if (rectContains(doc.zones[i].rect, p)) return doc.zones[i];
  return undefined;
}

/** The colour a cell is shown with: its own, else its centre node's type colour. */
export function cellFill(doc: BoardDoc, zone: Zone, cell: Cell): string | null {
  if (cell.fill) return cell.fill;
  const centre = zone.nodes.find((n) => n.anchor.at === 'center' && n.anchor.cell === cell.id);
  if (centre?.type) return indexOf(doc).nodeTypes.get(centre.type)?.color ?? null;
  return null;
}

/** A short description of an entity for lists and the properties panel. */
export function describe(doc: BoardDoc, id: string): string {
  const e = indexOf(doc).entities.get(id);
  if (!e) return id;
  if (e.kind === 'zone') return e.zone.name || id;
  if (e.kind === 'node') return e.node.name ? `${e.node.name} (${id})` : id;
  return id;
}

/** Colours offered for types and cells: the Portal palette and a few earthy board colours. */
// New types take these in order. Red comes last: it is also the colour of the selection.
export const SWATCHES = ['#4f8a3c', '#3d6fb6', '#d9a441', '#7b4fa0', '#b5763a', '#5aa0c8', '#9bbf5a', '#8a8f98', '#002657', '#e8dcc4', '#2f2f2f', '#fc3f3f'];
