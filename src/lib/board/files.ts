import { bytesEqual, bytesToText, textToBytes } from '../platform/bytes';
import { idKind } from '../project/ids';
import {
  ASSET_INDEX,
  KIND_FILE,
  RESOURCE_FILE,
  START_FILE,
  TABLE_FILE,
  TEMPLATE_FILE,
  assetIndexJson,
  assetPath,
  isAssetFile,
  kindFile,
  kindJson,
  limitsJson,
  readAssets,
  readKind,
  readLimits,
  readResource,
  readRules,
  readStart,
  readTable,
  readTemplate,
  resourceFile,
  resourceJson,
  rulesJson,
  startFile,
  startJson,
  tableCsv,
  tableFile,
  templateFile,
  templateJson,
} from '../things/files';
import { HOLDINGS, RESERVED_KIND_NAMES, componentKind, isBuiltinKind, rulesEmpty, type Holding, type SeatCopy, type Template } from '../things/model';
import { Bad, arr, color, id, num, obj, optId, parse, point, str } from './read';
import { STAGES_FILE, readStages, stagesJson } from '../time/files';
import { isRulesPath } from '../lang/source';
import { flatStages } from '../time/model';
import { round3, type Pt } from './geometry';
import { formatJson } from './json';
import {
  emptyBoard,
  indexOf,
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
 * boards/saved. Since Stage 3 the things are written here too (`../things/files.ts`), and
 * each zone may have a third file, boards/<zone>.start.json, with what its nodes hold when
 * the game starts. Since Stage 4 the stages and the game-end conditions are in
 * stages.json, next to the manifest (`../time/files.ts`). Since Stage 5 the rules files
 * (everything ending in .rules under rules/) are part of the document too, as text
 * (`../lang/source.ts`). File names come from IDs. A file that cannot be read is left
 * exactly as it is, reported, and kept out of the editor, so nothing is lost.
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

/**
 * Whether the board owns a path: rewriting the board may write or delete it. A table
 * (tables/<name>.csv) is owned only while its template is, so other CSV files there
 * are left alone.
 */
export function isBoardPath(path: string): boolean {
  return ZONE_FILE.test(path) || SAVED_FILE.test(path) || TYPE_FILE.test(path) || KIND_FILE.test(path) || RESOURCE_FILE.test(path) || TEMPLATE_FILE.test(path) || path === ASSET_INDEX || isAssetFile(path) || path === STAGES_FILE || isRulesPath(path);
}

function ownsTable(path: string, files: ReadonlyMap<string, unknown>, wanted: ReadonlyMap<string, unknown>): boolean {
  const m = TABLE_FILE.exec(path);
  if (!m) return false;
  const def = `templates/${m[1]}.json`;
  return files.has(def) || wanted.has(def);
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
  let m = START_FILE.exec(path) ?? LAYOUT_FILE.exec(path) ?? ZONE_FILE.exec(path);
  if (m) return `zone.${m[1]}`;
  m = SAVED_FILE.exec(path);
  if (m) return `layout.${m[1]}`;
  m = TYPE_FILE.exec(path);
  if (m) return `${m[1]}_type.${m[2]}`;
  m = KIND_FILE.exec(path);
  if (m) return `kind.${m[1]}`;
  m = RESOURCE_FILE.exec(path);
  if (m) return `resource.${m[1]}`;
  m = TEMPLATE_FILE.exec(path) ?? TABLE_FILE.exec(path);
  if (m) return `template.${m[1]}`;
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

// Stage 3's additions are written only when they are set, so files from Stage 2 stay as they were.

export function zoneLogicalJson(zone: Zone) {
  return {
    id: zone.id,
    name: zone.name,
    per_seat: zone.perSeat ? true : undefined,
    cells: zone.cells.map((c) => c.id),
    nodes: zone.nodes.map((n) => ({ id: n.id, name: n.name, type: n.type, cells: nodeCells(zone, n), limits: Object.keys(n.limits).length ? limitsJson(n.limits) : undefined })),
    channels: zone.channels.map((c) => ({ id: c.id, type: c.type, from: c.from, to: c.to })),
  };
}

export function zoneLayoutJson(zone: Zone) {
  const r = zone.rect;
  return {
    zone: zone.id,
    rect: [round3(r.x), round3(r.y), round3(r.w), round3(r.h)],
    art: zone.art ?? undefined,
    seat_copies: zone.seatCopies.length ? zone.seatCopies.map((c) => [round3(c.x), round3(c.y), round3(c.degrees)]) : undefined,
    cells: zone.cells.map((c) => ({ id: c.id, points: c.points.map(pt), fill: c.fill })),
    nodes: zone.nodes.map((n) => ({ id: n.id, ...anchorJson(n.anchor) })),
    channels: zone.channels.map((c) => ({ id: c.id, shown: c.shown })),
  };
}

export function nodeTypeJson(t: NodeType) {
  return {
    id: t.id,
    name: t.name,
    color: t.color,
    holds: t.holds === 'stack' ? undefined : t.holds,
    allow: rulesEmpty(t.allow) ? undefined : rulesJson(t.allow),
    block: rulesEmpty(t.block) ? undefined : rulesJson(t.block),
    shuffle: t.shuffle ? true : undefined,
  };
}

export function channelTypeJson(t: ChannelType) {
  return {
    id: t.id,
    name: t.name,
    color: t.color,
    direction: t.direction,
    angle: t.angle,
    allow: rulesEmpty(t.allow) ? undefined : rulesJson(t.allow),
    block: rulesEmpty(t.block) ? undefined : rulesJson(t.block),
  };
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

/** Every file the board and its things are kept in, by path: text, or the bytes of an asset. */
export function boardFiles(doc: BoardDoc): Map<string, string | Uint8Array> {
  const out = new Map<string, string | Uint8Array>();
  for (const zone of doc.zones) {
    const f = zoneFiles(zone.id);
    out.set(f.logical, formatJson(zoneLogicalJson(zone)));
    out.set(f.layout, formatJson(zoneLayoutJson(zone)));
    const start = startJson(zone);
    if (start) out.set(startFile(zone.id), formatJson(start));
  }
  for (const t of doc.nodeTypes) out.set(typeFile(t.id), formatJson(nodeTypeJson(t)));
  for (const t of doc.channelTypes) out.set(typeFile(t.id), formatJson(channelTypeJson(t)));
  for (const l of doc.layouts) out.set(savedLayoutFile(l.id), formatJson(savedLayoutJson(l)));
  for (const k of doc.kinds) out.set(kindFile(k.id), formatJson(kindJson(k)));
  for (const r of doc.resources) out.set(resourceFile(r.id), formatJson(resourceJson(r)));
  for (const t of doc.templates) {
    out.set(templateFile(t.id), formatJson(templateJson(t)));
    out.set(tableFile(t.id), tableCsv(t));
  }
  if (doc.assets.length) out.set(ASSET_INDEX, formatJson(assetIndexJson(doc.assets)));
  for (const a of doc.assets) out.set(assetPath(a), a.data);
  const time = stagesJson(doc.stages, doc.gameEnds);
  if (time) out.set(STAGES_FILE, formatJson(time));
  for (const r of doc.rules) out.set(r.path, r.text);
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
    if ((isBoardPath(path) || ownsTable(path, files, wanted)) && !keep.has(path) && !wanted.has(path)) continue;
    out.set(path, data);
  }
  for (const [path, content] of wanted) {
    if (keep.has(path)) continue;
    const old = files.get(path);
    if (typeof content === 'string') {
      if (old && bytesToText(old) === content) continue;
      out.set(path, textToBytes(content));
    } else {
      if (old && (old === content || bytesEqual(old, content))) continue;
      out.set(path, content);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------
// Reading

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
    return { id: nid, name: str(o.name ?? '', `${nid} name`), type: optId(o.type, 'node_type', `${nid} type`), anchor, limits: readLimits(o.limits, `${nid} limits`), things: [], resources: {}, shuffle: null };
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
  const art = ly.art === null || ly.art === undefined ? null : str(ly.art, 'The zone art');
  const seatCopies: SeatCopy[] = arr(ly.seat_copies ?? [], 'The seat copies').map((v, i) => {
    const a = arr(v, `Seat copy ${i + 2}`);
    if (a.length !== 3) throw new Bad(`Seat copy ${i + 2} is not [x, y, degrees].`);
    return { x: num(a[0], 'x'), y: num(a[1], 'y'), degrees: num(a[2], 'degrees') };
  });
  return { id: zoneId, name, rect, cells, nodes, channels, perSeat: lg.per_seat === true, seatCopies, art };
}

export function readNodeType(text: string): NodeType {
  const o = obj(parse(text), 'The file');
  const tid = id(o.id, 'node_type', 'The type ID');
  const holds = (o.holds ?? 'stack') as Holding;
  if (!HOLDINGS.includes(holds)) throw new Bad(`How it holds things (${String(holds)}) is not stack, bag, hand or spread.`);
  return { id: tid, name: str(o.name ?? '', 'The name'), color: color(o.color ?? '#8a8f98', 'The colour'), holds, allow: readRules(o.allow, 'Allow'), block: readRules(o.block, 'Block'), shuffle: o.shuffle === true };
}

const DIRECTIONS: Direction[] = ['two_way', 'one_way'];
const ANGLES: Angle[] = ['any', 'orthogonal', 'diagonal'];

export function readChannelType(text: string): ChannelType {
  const o = obj(parse(text), 'The file');
  const tid = id(o.id, 'channel_type', 'The type ID');
  const direction = (o.direction ?? 'two_way') as Direction;
  const angle = (o.angle ?? 'any') as Angle;
  if (!DIRECTIONS.includes(direction)) throw new Bad(`The direction (${String(direction)}) is not two_way or one_way.`);
  if (!ANGLES.includes(angle)) throw new Bad(`The angle (${String(angle)}) is not any, orthogonal or diagonal.`);
  return { id: tid, name: str(o.name ?? '', 'The name'), color: color(o.color ?? '#002657', 'The colour'), direction, angle, allow: readRules(o.allow, 'Allow'), block: readRules(o.block, 'Block') };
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

/** Reads the board and its things from a project's files. */
export function readBoard(files: ReadonlyMap<string, Uint8Array>): BoardLoad {
  const doc = emptyBoard();
  const broken: BrokenFile[] = [];
  const warnings: string[] = [];
  const text = (path: string) => bytesToText(files.get(path)!);
  const paths = [...files.keys()].sort();
  const problemOf = (e: unknown) => (e instanceof Bad ? e.message : String(e));

  for (const path of paths) {
    const m = ZONE_FILE.exec(path);
    if (!m || LAYOUT_FILE.test(path) || START_FILE.test(path)) continue;
    const layoutPath = `boards/${m[1]}.layout.json`;
    const startPath = `boards/${m[1]}.start.json`;
    try {
      if (!files.has(layoutPath)) throw new Bad(`Its layout file (${layoutPath}) is missing.`);
      const zone = readZone(text(path), text(layoutPath));
      if (files.has(startPath)) {
        let start;
        try {
          start = readStart(text(startPath));
          if (start.zone !== zone.id) throw new Bad(`It is for ${start.zone}, not ${zone.id}.`);
          const nodeIds = new Set(zone.nodes.map((n) => n.id));
          for (const nid of start.nodes.keys()) if (!nodeIds.has(nid)) throw new Bad(`It names ${nid}, which is not a node of ${zone.id}.`);
        } catch (e) {
          throw new Bad(`Its start file (${startPath}) cannot be read: ${problemOf(e)}`);
        }
        zone.nodes = zone.nodes.map((n) => {
          const s = start.nodes.get(n.id);
          return s ? { ...n, things: s.things, resources: s.resources, shuffle: s.shuffle } : n;
        });
      }
      doc.zones.push(zone);
    } catch (e) {
      broken.push({ path, problem: problemOf(e) });
      for (const partner of [layoutPath, startPath]) if (files.has(partner)) broken.push({ path: partner, problem: `Kept with ${path}, which cannot be read.` });
    }
  }
  for (const path of paths) {
    const m = LAYOUT_FILE.exec(path) ?? START_FILE.exec(path);
    if (m && !files.has(`boards/${m[1]}.json`)) broken.push({ path, problem: `Its zone file (boards/${m[1]}.json) is missing.` });
  }
  for (const path of paths) {
    try {
      const t = TYPE_FILE.exec(path);
      if (t) {
        if (t[1] === 'node') doc.nodeTypes.push(readNodeType(text(path)));
        else doc.channelTypes.push(readChannelType(text(path)));
      } else if (SAVED_FILE.test(path)) doc.layouts.push(readSavedLayout(text(path)));
      else if (KIND_FILE.test(path)) {
        const k = readKind(text(path));
        if (isBuiltinKind(k.id)) throw new Bad(`${k.id} is built in.`);
        if (RESERVED_KIND_NAMES.has(componentKind(k.id))) throw new Bad(`${componentKind(k.id)} cannot be a kind's name: other IDs start with it.`);
        doc.kinds.push(k);
      } else if (RESOURCE_FILE.test(path)) doc.resources.push(readResource(text(path)));
    } catch (e) {
      broken.push({ path, problem: problemOf(e) });
    }
  }

  // Templates, each with its table, once the kinds are known.
  const kindIds = new Set<string>([...doc.kinds.map((k) => k.id)]);
  for (const path of paths) {
    const m = TEMPLATE_FILE.exec(path);
    if (!m) continue;
    const tablePath = `tables/${m[1]}.csv`;
    try {
      const def = readTemplate(text(path));
      if (!isBuiltinKind(def.kind) && !kindIds.has(def.kind)) throw new Bad(`Its kind, ${def.kind}, is not in the project.`);
      let components: Template['components'] = [];
      if (files.has(tablePath)) {
        try {
          const t = readTable(text(tablePath), def);
          components = t.components;
          warnings.push(...t.warnings);
        } catch (e) {
          throw new Bad(`Its table (${tablePath}) cannot be read: ${problemOf(e)}`);
        }
      }
      doc.templates.push({ ...def, components });
    } catch (e) {
      broken.push({ path, problem: problemOf(e) });
      if (files.has(tablePath)) broken.push({ path: tablePath, problem: `Kept with ${path}, which cannot be read.` });
    }
  }
  // A table with no template is not the project's: it is left alone, and its name stays taken.
  const strayTables = paths.filter((path) => {
    const m = TABLE_FILE.exec(path);
    return m && !files.has(`templates/${m[1]}.json`);
  });

  if (files.has(STAGES_FILE)) {
    try {
      const t = readStages(text(STAGES_FILE));
      doc.stages = t.stages;
      doc.gameEnds = t.gameEnds;
    } catch (e) {
      broken.push({ path: STAGES_FILE, problem: problemOf(e) });
      doc.stagesKept = true;
    }
  }

  // Rules files are text, kept exactly as written (Stage 5).
  const strict = new TextDecoder('utf-8', { fatal: true });
  for (const path of paths) {
    if (!isRulesPath(path)) continue;
    try {
      doc.rules.push({ path, text: strict.decode(files.get(path)!) });
    } catch {
      broken.push({ path, problem: 'It is not text (UTF-8), so it is kept as it is.' });
    }
  }

  let missingAssets: string[] = [];
  try {
    const a = readAssets(files, files.has(ASSET_INDEX) ? text(ASSET_INDEX) : null);
    doc.assets = a.assets;
    missingAssets = a.missing;
    warnings.push(...a.warnings);
  } catch (e) {
    broken.push({ path: ASSET_INDEX, problem: `${problemOf(e)} The asset files are listed again by their names.` });
    doc.assets = readAssets(files, null).assets;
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
    if (clash) {
      broken.push({ path, problem: clash }, { path: zoneFiles(z.id).layout, problem: `Kept with ${path}.` });
      if (files.has(startFile(z.id))) broken.push({ path: startFile(z.id), problem: `Kept with ${path}.` });
    } else okZones.push(z);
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
  doc.kinds = pick(doc.kinds, kindFile);
  doc.resources = pick(doc.resources, resourceFile);
  doc.templates = doc.templates.filter((t) => {
    const path = templateFile(t.id);
    const clash = [t.id, ...t.components.map((c) => c.id)].map((eid) => claim(eid, path)).find(Boolean);
    if (clash) {
      broken.push({ path, problem: clash });
      if (files.has(tableFile(t.id))) broken.push({ path: tableFile(t.id), problem: `Kept with ${path}.` });
    }
    return !clash;
  });
  doc.assets = doc.assets.filter((a) => {
    const clash = claim(a.id, ASSET_INDEX);
    if (clash) warnings.push(clash);
    return !clash;
  });
  if (doc.stages.length || doc.gameEnds.length) {
    const clash = [...flatStages(doc.stages).map((x) => x.stage.id), ...doc.gameEnds.map((g) => g.id)].map((eid) => claim(eid, STAGES_FILE)).find(Boolean);
    if (clash) {
      broken.push({ path: STAGES_FILE, problem: clash });
      doc.stages = [];
      doc.gameEnds = [];
      doc.stagesKept = true;
    }
  }
  doc.reserved = [...new Set([...broken.map((b) => reservedId(b.path)), ...strayTables.map(reservedId), ...missingAssets].filter((x): x is string => !!x))];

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
  warnings.push(...thingWarnings(doc), ...timeWarnings(doc));
  return { doc, broken, warnings };
}

/** References from the stages and the game-end conditions to what is not in the project. */
export function timeWarnings(doc: BoardDoc): string[] {
  const out: string[] = [];
  const index = indexOf(doc);
  const node = (owner: string, v: string | null) => {
    if (v && index.entities.get(v)?.kind !== 'node') out.push(`${owner} names ${v}, which is not a node in the project.`);
  };
  const resource = (owner: string, v: string | null) => {
    if (v && !index.resources.has(v)) out.push(`${owner} counts ${v}, which is not in the project.`);
  };
  for (const { stage } of flatStages(doc.stages)) {
    if (stage.actors === 'dynamic' && stage.order === 'track') {
      for (const n of stage.track) node(stage.id, n);
      if (stage.marker && !index.components.has(stage.marker) && !index.templates.has(stage.marker)) out.push(`${stage.id} is marked by ${stage.marker}, which is not in the project.`);
    }
    if (stage.end.by === 'empty') {
      node(stage.id, stage.end.node);
      resource(stage.id, stage.end.resource);
    }
  }
  for (const g of doc.gameEnds) {
    node(g.id, g.node);
    resource(g.id, g.resource);
    node(g.id, g.scoreNode);
    resource(g.id, g.scoreResource);
  }
  return [...new Set(out)];
}

/** References from things and the starting setup to what is not in the project. */
export function thingWarnings(doc: BoardDoc): string[] {
  const out: string[] = [];
  const assets = new Set(doc.assets.map((a) => a.id));
  const resources = new Set(doc.resources.map((r) => r.id));
  const templates = new Map(doc.templates.map((t) => [t.id, t]));
  const components = new Map(doc.templates.flatMap((t) => t.components.map((c) => [c.id, t] as const)));
  for (const t of doc.templates)
    for (const f of t.faces)
      for (const e of f.elements) {
        if (e.type === 'image' && e.asset && !assets.has(e.asset)) out.push(`${t.id}: an image on the ${f.name} face uses ${e.asset}, which is not in the project.`);
        if (e.type === 'text' && e.font && !assets.has(e.font)) out.push(`${t.id}: text on the ${f.name} face uses the font ${e.font}, which is not in the project.`);
      }
  for (const z of doc.zones) {
    if (z.art && !assets.has(z.art) && !components.has(z.art)) out.push(`${z.id} shows ${z.art}, which is not in the project.`);
    for (const n of z.nodes) {
      for (const t of n.things) {
        const template = 'component' in t ? components.get(t.component) : templates.get(t.template);
        const what = 'component' in t ? t.component : t.template;
        if (!template) out.push(`${n.id} starts with ${what}, which is not in the project.`);
        else if (t.face !== null && !template.faces.some((f) => f.name === t.face)) out.push(`${n.id} starts with ${what} on a face called ${t.face}, which it does not have.`);
      }
      for (const r of [...Object.keys(n.resources), ...Object.keys(n.limits)]) if (!resources.has(r)) out.push(`${n.id} counts ${r}, which is not in the project.`);
    }
  }
  return [...new Set(out)];
}
