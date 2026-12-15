import { bytesToText, textToBytes } from '../platform/bytes';
import { isValidId, idKind } from '../project/ids';
import { round3, type Pt } from './geometry';
import { formatJson } from './json';
import {
  emptyBoard,
  nodeCells,
  type Anchor,
  type Angle,
  type BoardDoc,
  type BoardNode,
  type Cell,
  type Channel,
  type ChannelType,
  type Direction,
  type NodeType,
  type SavedLayout,
  type Zone,
} from './model';

/**
 * How the board is kept in the project folder (SPEC: Project files and assets; physical
 * and logical layout). Each zone is two files:
 *
 *   boards/<zone>.json         the logical layout the engine works with: the zone, its
 *                              cells, its nodes (with their types and the cells they are
 *                              on) and the channels that start in it
 *   boards/<zone>.layout.json  what the player sees: where the zone lies and its size,
 *                              each cell's shape and colour, where each node sits, and
 *                              whether each channel is drawn
 *
 * Types are one file each in types/node and types/channel; saved layouts are in
 * boards/saved. File names come from IDs. A file that cannot be read is left exactly as
 * it is, reported, and kept out of the editor, so nothing is lost.
 */

export interface BrokenFile {
  path: string;
  problem: string;
}

export interface BoardLoad {
  doc: BoardDoc;
  broken: BrokenFile[];
  /** Things that load but look wrong, such as a channel to a node that does not exist. */
  warnings: string[];
}

const ZONE_FILE = /^boards\/([^/]+)\.json$/;
const LAYOUT_FILE = /^boards\/([^/]+)\.layout\.json$/;
const SAVED_FILE = /^boards\/saved\/([^/]+)\.json$/;
const TYPE_FILE = /^types\/(node|channel)\/([^/]+)\.json$/;

/** Whether the board owns a path: rewriting the board may write or delete it. */
export function isBoardPath(path: string): boolean {
  return ZONE_FILE.test(path) || SAVED_FILE.test(path) || TYPE_FILE.test(path);
}

const nameOf = (id: string) => id.slice(id.indexOf('.') + 1);

export function zoneFiles(id: string): { logical: string; layout: string } {
  return { logical: `boards/${nameOf(id)}.json`, layout: `boards/${nameOf(id)}.layout.json` };
}

export function typeFile(id: string): string {
  return `types/${idKind(id) === 'node_type' ? 'node' : 'channel'}/${nameOf(id)}.json`;
}

export function savedLayoutFile(id: string): string {
  return `boards/saved/${nameOf(id)}.json`;
}

/** The ID a board file's name stands for: boards/coast.json is zone.coast. */
function reservedId(path: string): string | null {
  let m = LAYOUT_FILE.exec(path) ?? ZONE_FILE.exec(path);
  if (m) return `zone.${m[1]}`;
  m = SAVED_FILE.exec(path);
  if (m) return `layout.${m[1]}`;
  m = TYPE_FILE.exec(path);
  if (m) return `${m[1]}_type.${m[2]}`;
  return null;
}

// ---------------------------------------------------------------------------------
// Writing

const pt = (p: Pt) => [round3(p[0]), round3(p[1])];

function anchorJson(a: Anchor) {
  if (a.at === 'free') return { at: 'free', pos: pt(a.pos) };
  if (a.at === 'center') return { at: 'center', cell: a.cell };
  return { at: a.at, cell: a.cell, index: a.index };
}

export function zoneLogicalJson(zone: Zone) {
  return {
    id: zone.id,
    name: zone.name,
    cells: zone.cells.map((c) => c.id),
    nodes: zone.nodes.map((n) => ({ id: n.id, name: n.name, type: n.type, cells: nodeCells(zone, n) })),
    channels: zone.channels.map((c) => ({ id: c.id, type: c.type, from: c.from, to: c.to })),
  };
}

export function zoneLayoutJson(zone: Zone) {
  const r = zone.rect;
  return {
    zone: zone.id,
    rect: [round3(r.x), round3(r.y), round3(r.w), round3(r.h)],
    cells: zone.cells.map((c) => ({ id: c.id, points: c.points.map(pt), fill: c.fill })),
    nodes: zone.nodes.map((n) => ({ id: n.id, ...anchorJson(n.anchor) })),
    channels: zone.channels.map((c) => ({ id: c.id, shown: c.shown })),
  };
}

export function nodeTypeJson(t: NodeType) {
  return { id: t.id, name: t.name, color: t.color };
}

export function channelTypeJson(t: ChannelType) {
  return { id: t.id, name: t.name, color: t.color, direction: t.direction, angle: t.angle };
}

export function savedLayoutJson(l: SavedLayout) {
  return {
    id: l.id,
    name: l.name,
    cells: l.cells.map((c) => ({ key: c.key, points: c.points.map(pt), fill: c.fill })),
    nodes: l.nodes.map((n) => ({ key: n.key, name: n.name, type: n.type, ...anchorJson(n.anchor) })),
    channels: l.channels.map((c) => ({ key: c.key, type: c.type, from: c.from, to: c.to, shown: c.shown })),
  };
}

/** Every board file for a board, by path. */
export function boardFiles(doc: BoardDoc): Map<string, string> {
  const out = new Map<string, string>();
  for (const zone of doc.zones) {
    const f = zoneFiles(zone.id);
    out.set(f.logical, formatJson(zoneLogicalJson(zone)));
    out.set(f.layout, formatJson(zoneLayoutJson(zone)));
  }
  for (const t of doc.nodeTypes) out.set(typeFile(t.id), formatJson(nodeTypeJson(t)));
  for (const t of doc.channelTypes) out.set(typeFile(t.id), formatJson(channelTypeJson(t)));
  for (const l of doc.layouts) out.set(savedLayoutFile(l.id), formatJson(savedLayoutJson(l)));
  return out;
}

/**
 * The project's files with the board written in: board files that changed are replaced,
 * board files that went are removed, and everything else (including files that could not
 * be read) is kept as it is.
 */
export function writeBoard(files: ReadonlyMap<string, Uint8Array>, doc: BoardDoc, keep: ReadonlySet<string>): Map<string, Uint8Array> {
  const wanted = boardFiles(doc);
  const out = new Map<string, Uint8Array>();
  for (const [path, data] of files) {
    if (isBoardPath(path) && !keep.has(path) && !wanted.has(path)) continue;
    out.set(path, data);
  }
  for (const [path, text] of wanted) {
    if (keep.has(path)) continue;
    const old = files.get(path);
    if (old && bytesToText(old) === text) continue;
    out.set(path, textToBytes(text));
  }
  return out;
}

// ---------------------------------------------------------------------------------
// Reading

class Bad extends Error {}

function obj(v: unknown, what: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Bad(`${what} is not an object.`);
  return v as Record<string, unknown>;
}
function arr(v: unknown, what: string): unknown[] {
  if (!Array.isArray(v)) throw new Bad(`${what} is not a list.`);
  return v;
}
function str(v: unknown, what: string): string {
  if (typeof v !== 'string') throw new Bad(`${what} is not text.`);
  return v;
}
function num(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Bad(`${what} is not a number.`);
  return v;
}
function id(v: unknown, kind: string | string[], what: string): string {
  const s = str(v, what);
  const kinds = Array.isArray(kind) ? kind : [kind];
  if (!isValidId(s) || !kinds.includes(idKind(s))) throw new Bad(`${what} (${s}) is not a ${kinds.join(' or ')} ID.`);
  return s;
}
function optId(v: unknown, kind: string, what: string): string | null {
  return v === null || v === undefined ? null : id(v, kind, what);
}
function point(v: unknown, what: string): Pt {
  const a = arr(v, what);
  if (a.length !== 2) throw new Bad(`${what} is not a point.`);
  return [num(a[0], what), num(a[1], what)];
}
function color(v: unknown, what: string): string {
  const s = str(v, what);
  if (!/^#[0-9a-fA-F]{6}$/.test(s)) throw new Bad(`${what} (${s}) is not a colour like #4f8a3c.`);
  return s.toLowerCase();
}
function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Bad('It is not valid JSON.');
  }
}

function readAnchor(o: Record<string, unknown>, what: string, cellKey: (v: unknown) => string): Anchor {
  const at = o.at;
  if (at === 'free') return { at: 'free', pos: point(o.pos, `${what} position`) };
  if (at === 'center') return { at: 'center', cell: cellKey(o.cell) };
  if (at === 'edge' || at === 'vertex') {
    const index = num(o.index, `${what} index`);
    if (!Number.isInteger(index) || index < 0) throw new Bad(`${what} index is not a whole number.`);
    return { at, cell: cellKey(o.cell), index };
  }
  throw new Bad(`${what} has no placement (at: centre, edge, vertex or free).`);
}

function readZone(logicalText: string, layoutText: string): Zone {
  const lg = obj(parse(logicalText), 'The file');
  const zoneId = id(lg.id, 'zone', 'The zone ID');
  const name = str(lg.name ?? '', 'The zone name');
  const ly = obj(parse(layoutText), 'The layout file');
  if (ly.zone !== zoneId) throw new Bad(`The layout file is for ${String(ly.zone)}, not ${zoneId}.`);
  const rectA = arr(ly.rect, 'The zone rectangle');
  if (rectA.length !== 4) throw new Bad('The zone rectangle is not [x, y, width, height].');
  const rect = { x: num(rectA[0], 'x'), y: num(rectA[1], 'y'), w: num(rectA[2], 'width'), h: num(rectA[3], 'height') };

  const shapes = new Map<string, { points: Pt[]; fill: string | null }>();
  for (const c of arr(ly.cells ?? [], 'The layout cells')) {
    const o = obj(c, 'A layout cell');
    const cid = id(o.id, 'cell', 'A layout cell ID');
    const points = arr(o.points, `${cid} points`).map((p) => point(p, `A point of ${cid}`));
    shapes.set(cid, { points, fill: o.fill === null || o.fill === undefined ? null : color(o.fill, `${cid} fill`) });
  }
  const cells: Cell[] = arr(lg.cells ?? [], 'The cells').map((v) => {
    const cid = id(v, 'cell', 'A cell ID');
    const shape = shapes.get(cid);
    if (!shape) throw new Bad(`${cid} has no shape in the layout file.`);
    return { id: cid, ...shape };
  });
  const cellIds = new Set(cells.map((c) => c.id));
  const cellKey = (v: unknown) => {
    const cid = id(v, 'cell', 'A node’s cell');
    if (!cellIds.has(cid)) throw new Bad(`A node is placed on ${cid}, which is not a cell of this zone.`);
    return cid;
  };

  const anchors = new Map<string, Anchor>();
  for (const n of arr(ly.nodes ?? [], 'The layout nodes')) {
    const o = obj(n, 'A layout node');
    const nid = id(o.id, 'node', 'A layout node ID');
    anchors.set(nid, readAnchor(o, nid, cellKey));
  }
  const nodes: BoardNode[] = arr(lg.nodes ?? [], 'The nodes').map((v) => {
    const o = obj(v, 'A node');
    const nid = id(o.id, 'node', 'A node ID');
    const anchor = anchors.get(nid);
    if (!anchor) throw new Bad(`${nid} has no placement in the layout file.`);
    return { id: nid, name: str(o.name ?? '', `${nid} name`), type: optId(o.type, 'node_type', `${nid} type`), anchor };
  });

  const shown = new Map<string, boolean>();
  for (const c of arr(ly.channels ?? [], 'The layout channels')) {
    const o = obj(c, 'A layout channel');
    shown.set(id(o.id, 'channel', 'A layout channel ID'), o.shown !== false);
  }
  const channels: Channel[] = arr(lg.channels ?? [], 'The channels').map((v) => {
    const o = obj(v, 'A channel');
    const chid = id(o.id, 'channel', 'A channel ID');
    return {
      id: chid,
      type: optId(o.type, 'channel_type', `${chid} type`),
      from: id(o.from, ['node', 'zone'], `${chid} from`),
      to: id(o.to, ['node', 'zone'], `${chid} to`),
      shown: shown.get(chid) ?? true,
    };
  });
  return { id: zoneId, name, rect, cells, nodes, channels };
}

function readNodeType(text: string): NodeType {
  const o = obj(parse(text), 'The file');
  const tid = id(o.id, 'node_type', 'The type ID');
  return { id: tid, name: str(o.name ?? '', 'The name'), color: color(o.color ?? '#8a8f98', 'The colour') };
}

const DIRECTIONS: Direction[] = ['two_way', 'one_way'];
const ANGLES: Angle[] = ['any', 'orthogonal', 'diagonal'];

function readChannelType(text: string): ChannelType {
  const o = obj(parse(text), 'The file');
  const tid = id(o.id, 'channel_type', 'The type ID');
  const direction = (o.direction ?? 'two_way') as Direction;
  const angle = (o.angle ?? 'any') as Angle;
  if (!DIRECTIONS.includes(direction)) throw new Bad(`The direction (${String(direction)}) is not two_way or one_way.`);
  if (!ANGLES.includes(angle)) throw new Bad(`The angle (${String(angle)}) is not any, orthogonal or diagonal.`);
  return { id: tid, name: str(o.name ?? '', 'The name'), color: color(o.color ?? '#002657', 'The colour'), direction, angle };
}

export function readSavedLayout(text: string): SavedLayout {
  const o = obj(parse(text), 'The file');
  const lid = id(o.id, 'layout', 'The layout ID');
  const key = (v: unknown, what: string) => str(v, what);
  const cells = arr(o.cells ?? [], 'The cells').map((v) => {
    const c = obj(v, 'A cell');
    return { key: key(c.key, 'A cell key'), points: arr(c.points, 'Cell points').map((p) => point(p, 'A cell point')), fill: c.fill == null ? null : color(c.fill, 'A cell fill') };
  });
  const cellKeys = new Set(cells.map((c) => c.key));
  const nodes = arr(o.nodes ?? [], 'The nodes').map((v) => {
    const n = obj(v, 'A node');
    const nkey = key(n.key, 'A node key');
    const anchor = readAnchor(n, nkey, (c) => {
      const k = key(c, 'A node’s cell');
      if (!cellKeys.has(k)) throw new Bad(`A node is placed on ${k}, which is not a cell of this layout.`);
      return k;
    });
    return { key: nkey, name: str(n.name ?? '', 'A node name'), type: optId(n.type, 'node_type', 'A node type'), anchor };
  });
  const channels = arr(o.channels ?? [], 'The channels').map((v) => {
    const c = obj(v, 'A channel');
    return { key: key(c.key, 'A channel key'), type: optId(c.type, 'channel_type', 'A channel type'), from: key(c.from, 'A channel end'), to: key(c.to, 'A channel end'), shown: c.shown !== false };
  });
  return { id: lid, name: str(o.name ?? '', 'The name'), cells, nodes, channels };
}

/** Reads the board from a project's files. */
export function readBoard(files: ReadonlyMap<string, Uint8Array>): BoardLoad {
  const doc = emptyBoard();
  const broken: BrokenFile[] = [];
  const warnings: string[] = [];
  const text = (path: string) => bytesToText(files.get(path)!);
  const paths = [...files.keys()].sort();

  for (const path of paths) {
    const m = ZONE_FILE.exec(path);
    if (!m || LAYOUT_FILE.test(path)) continue;
    const layoutPath = `boards/${m[1]}.layout.json`;
    try {
      if (!files.has(layoutPath)) throw new Bad(`Its layout file (${layoutPath}) is missing.`);
      doc.zones.push(readZone(text(path), text(layoutPath)));
    } catch (e) {
      const problem = e instanceof Bad ? e.message : String(e);
      broken.push({ path, problem });
      if (files.has(layoutPath)) broken.push({ path: layoutPath, problem: `Kept with ${path}, which cannot be read.` });
    }
  }
  for (const path of paths) {
    const m = LAYOUT_FILE.exec(path);
    if (m && !files.has(`boards/${m[1]}.json`)) broken.push({ path, problem: `Its zone file (boards/${m[1]}.json) is missing.` });
  }
  for (const path of paths) {
    try {
      const t = TYPE_FILE.exec(path);
      if (t) {
        if (t[1] === 'node') doc.nodeTypes.push(readNodeType(text(path)));
        else doc.channelTypes.push(readChannelType(text(path)));
      } else if (SAVED_FILE.test(path)) doc.layouts.push(readSavedLayout(text(path)));
    } catch (e) {
      broken.push({ path, problem: e instanceof Bad ? e.message : String(e) });
    }
  }

  // Duplicate IDs: the second file that uses one is kept out of the editor.
  const seen = new Map<string, string>();
  const claim = (eid: string, path: string) => {
    const first = seen.get(eid);
    if (first && first !== path) return `${eid} is also used in ${first}.`;
    seen.set(eid, path);
    return null;
  };
  const okZones: Zone[] = [];
  for (const z of doc.zones) {
    const path = zoneFiles(z.id).logical;
    const clash = [z.id, ...z.cells.map((c) => c.id), ...z.nodes.map((n) => n.id), ...z.channels.map((c) => c.id)].map((eid) => claim(eid, path)).find(Boolean);
    if (clash) broken.push({ path, problem: clash }, { path: zoneFiles(z.id).layout, problem: `Kept with ${path}.` });
    else okZones.push(z);
  }
  doc.zones = okZones;
  const pick = <T extends { id: string }>(list: T[], file: (id: string) => string) =>
    list.filter((t) => {
      const clash = claim(t.id, file(t.id));
      if (clash) broken.push({ path: file(t.id), problem: clash });
      return !clash;
    });
  doc.nodeTypes = pick(doc.nodeTypes, typeFile);
  doc.channelTypes = pick(doc.channelTypes, typeFile);
  doc.layouts = pick(doc.layouts, savedLayoutFile);
  doc.reserved = [...new Set(broken.map((b) => reservedId(b.path)).filter((x): x is string => !!x))];

  // A file whose name does not match its ID is read, and gets the right name when the board is next written.
  const ends = new Set<string>([...doc.zones.map((z) => z.id), ...doc.zones.flatMap((z) => z.nodes.map((n) => n.id))]);
  const nodeTypeIds = new Set(doc.nodeTypes.map((t) => t.id));
  const channelTypeIds = new Set(doc.channelTypes.map((t) => t.id));
  for (const z of doc.zones) {
    for (const c of z.channels) {
      for (const end of [c.from, c.to]) if (!ends.has(end)) warnings.push(`${c.id} connects to ${end}, which is not in the project.`);
      if (c.type && !channelTypeIds.has(c.type)) warnings.push(`${c.id} has the type ${c.type}, which is not in the project.`);
    }
    for (const n of z.nodes) if (n.type && !nodeTypeIds.has(n.type)) warnings.push(`${n.id} has the type ${n.type}, which is not in the project.`);
  }
  return { doc, broken, warnings };
}
