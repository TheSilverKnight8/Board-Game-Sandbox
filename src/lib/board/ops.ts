import { idKind, idProblem } from '../project/ids';
import { applyThingOp, THING_OPS, type ThingOp } from '../things/ops';
import { applyTimeOp, TIME_OPS, type TimeOp } from '../time/ops';
import { componentKind, isBuiltinKind, newKindProblem, noRules, type Holding, type Rules } from '../things/model';
import { generateGrid, type GridSpec } from './generate';
import { add, bounds, centroid, edgeMidpoint, edgesTouch, ptKey, rectCentre, rotate, sub, type Pt, type Rect } from './geometry';
import { Ids, OpError, nextColour, plural, type OpResult } from './opsBase';
import { dropIds, mapIds } from './refs';
import { dropRuleOwners } from '../lang/rename';
import { applyRulesOp, RULES_OPS, type RulesOp } from '../lang/ops';
import {
  anchorPos,
  parseSeatCopyId,
  seatCopyAt,
  findCell,
  indexOf,
  nodePos,
  zoneAt,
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
 * Every change to the board, as data. The canvas and the properties panel (which may be
 * in a window of its own) send these; `applyOp` makes the new board without changing the
 * old one, which is what undo keeps.
 */
export type BoardOp =
  | { op: 'add-zone'; name: string; rect: Rect }
  | { op: 'set-zone'; id: string; name?: string; rect?: Rect; perSeat?: boolean; art?: string | null }
  | { op: 'move'; ids: string[]; dx: number; dy: number }
  | { op: 'rotate'; ids: string[]; degrees: number }
  | { op: 'delete'; ids: string[] }
  | { op: 'duplicate'; ids: string[]; dx: number; dy: number }
  | { op: 'add-cell'; points: Pt[] }
  | { op: 'add-node'; anchor: Anchor; zone?: string; type?: string | null }
  | { op: 'add-channel'; from: string; to: string; type?: string | null }
  | { op: 'set-nodes'; ids: string[]; name?: string; type?: string | null }
  | { op: 'set-channels'; ids: string[]; type?: string | null; shown?: boolean }
  | { op: 'reverse-channel'; id: string }
  | { op: 'set-cells'; ids: string[]; fill: string | null }
  | { op: 'add-centre-nodes'; ids: string[] }
  | { op: 'rename'; from: string; to: string }
  | { op: 'generate'; zone: string; spec: GridSpec }
  | { op: 'connect-touching'; ids: string[]; type?: string | null }
  | { op: 'add-type'; kind: 'node' | 'channel'; name?: string }
  | { op: 'set-type'; id: string; name?: string; color?: string; direction?: Direction; angle?: Angle; holds?: Holding; allow?: Rules; block?: Rules; shuffle?: boolean }
  | { op: 'delete-type'; id: string }
  | { op: 'save-layout'; ids: string[]; name: string }
  | { op: 'set-layout'; id: string; name: string }
  | { op: 'delete-layout'; id: string }
  | { op: 'place-layout'; layout: string; at: Pt; degrees: number }
  | { op: 'import-layout'; layout: SavedLayout; types: (NodeType | ChannelType)[] }
  | { op: 'import-channel-type'; type: ChannelType }
  | ThingOp
  | TimeOp
  | RulesOp;

export { OpError, type OpResult };

// ---------------------------------------------------------------------------------
// Helpers

const zoneBase = (zoneId: string) => zoneId.slice(zoneId.indexOf('.') + 1);

/** A new node with nothing on it. */
const newNode = (id: string, type: string | null, anchor: Anchor, name = ''): BoardNode => ({ id, name, type, anchor, limits: {}, things: [], resources: {}, shuffle: null });

const newZone = (id: string, name: string, rect: Rect): Zone => ({ id, name, rect, cells: [], nodes: [], channels: [], perSeat: false, seatCopies: [], art: null });

function withZone(doc: BoardDoc, id: string, f: (z: Zone) => Zone): BoardDoc {
  return { ...doc, zones: doc.zones.map((z) => (z.id === id ? f(z) : z)) };
}

function moveCell(c: Cell, d: Pt): Cell {
  return { ...c, points: c.points.map((p) => add(p, d)) };
}

function moveNode(n: BoardNode, d: Pt): BoardNode {
  return n.anchor.at === 'free' ? { ...n, anchor: { at: 'free', pos: add(n.anchor.pos, d) } } : n;
}

function zoneOrThrow(doc: BoardDoc, id: string): Zone {
  const z = doc.zones.find((x) => x.id === id);
  if (!z) throw new OpError(`${id} is not a zone of this board.`);
  return z;
}

/**
 * Puts every channel in the zone it starts from, and drops channels whose ends are gone.
 * Returns how many were dropped.
 */
function settleChannels(doc: BoardDoc): { doc: BoardDoc; dropped: number } {
  const zoneOfEnd = new Map<string, string>();
  for (const z of doc.zones) {
    zoneOfEnd.set(z.id, z.id);
    for (const n of z.nodes) zoneOfEnd.set(n.id, z.id);
  }
  const all = doc.zones.flatMap((z) => z.channels.map((c) => ({ c, z: z.id })));
  let dropped = 0;
  const byZone = new Map<string, Channel[]>(doc.zones.map((z) => [z.id, []]));
  let moved = false;
  for (const { c, z } of all) {
    const home = zoneOfEnd.get(c.from);
    if (!home || !zoneOfEnd.has(c.to)) {
      dropped++;
      continue;
    }
    if (home !== z) moved = true;
    byZone.get(home)!.push(c);
  }
  if (!dropped && !moved) return { doc, dropped };
  return { doc: { ...doc, zones: doc.zones.map((z) => ({ ...z, channels: byZone.get(z.id)! })) }, dropped };
}

/** The cells and nodes picked by a selection: whole zones, cells (with their nodes) and free nodes. */
function collect(doc: BoardDoc, ids: readonly string[]) {
  const sel = new Set(ids);
  const cells: { zone: Zone; cell: Cell }[] = [];
  const nodes: { zone: Zone; node: BoardNode }[] = [];
  for (const zone of doc.zones) {
    const whole = sel.has(zone.id);
    const zoneCells = new Set<string>();
    for (const cell of zone.cells)
      if (whole || sel.has(cell.id)) {
        cells.push({ zone, cell });
        zoneCells.add(cell.id);
      }
    for (const node of zone.nodes) {
      const a = node.anchor;
      if (a.at === 'free' ? whole || sel.has(node.id) : zoneCells.has(a.cell)) nodes.push({ zone, node });
    }
  }
  const nodeIds = new Set(nodes.map((n) => n.node.id));
  const channels = doc.zones.flatMap((z) => z.channels).filter((c) => nodeIds.has(c.from) && nodeIds.has(c.to));
  return { cells, nodes, channels };
}

function layoutFrom(doc: BoardDoc, ids: readonly string[], id: string, name: string, withThings = false): SavedLayout {
  const { cells, nodes, channels } = collect(doc, ids);
  if (cells.length === 0 && nodes.length === 0) throw new OpError('Select cells or nodes first.');
  const pts: Pt[] = [...cells.flatMap((c) => c.cell.points), ...nodes.filter((n) => n.node.anchor.at === 'free').map((n) => nodePos(n.zone, n.node))];
  const b = bounds(pts);
  const centre: Pt = [b.x + b.w / 2, b.y + b.h / 2];
  const cellKey = new Map(cells.map((c, i) => [c.cell.id, `c${i + 1}`]));
  const nodeKey = new Map(nodes.map((n, i) => [n.node.id, `n${i + 1}`]));
  return {
    id,
    name,
    cells: cells.map((c) => ({ key: cellKey.get(c.cell.id)!, points: c.cell.points.map((p) => sub(p, centre)), fill: c.cell.fill })),
    nodes: nodes.map((n) => {
      const a = n.node.anchor;
      const anchor: Anchor = a.at === 'free' ? { at: 'free', pos: sub(a.pos, centre) } : { ...a, cell: cellKey.get(a.cell)! };
      const things = withThings ? { limits: n.node.limits, things: n.node.things, resources: n.node.resources, shuffle: n.node.shuffle } : {};
      return { key: nodeKey.get(n.node.id)!, name: n.node.name, type: n.node.type, anchor, ...things };
    }),
    channels: channels.map((c, i) => ({ key: `h${i + 1}`, type: c.type, from: nodeKey.get(c.from)!, to: nodeKey.get(c.to)!, shown: c.shown })),
  };
}

/** Adds a layout's cells, nodes and channels to the zone at `at`, turned by `degrees`. */
function placeLayout(doc: BoardDoc, layout: SavedLayout, at: Pt, degrees: number, zoneHint?: string): OpResult {
  const zone = zoneHint ? zoneOrThrow(doc, zoneHint) : zoneAt(doc, at);
  if (!zone) throw new OpError('Place it inside a zone.');
  const ids = new Ids(doc);
  const base = zoneBase(zone.id);
  const index = indexOf(doc);
  const place = (p: Pt) => add(rotate(p, [0, 0], degrees), at);
  const cellId = new Map(layout.cells.map((c) => [c.key, ids.numbered('cell', base)]));
  const nodeId = new Map(layout.nodes.map((n) => [n.key, ids.numbered('node', base)]));
  const cells: Cell[] = layout.cells.map((c) => ({ id: cellId.get(c.key)!, points: c.points.map(place), fill: c.fill }));
  const nodes: BoardNode[] = layout.nodes.map((n) => {
    const a = n.anchor;
    const anchor: Anchor = a.at === 'free' ? { at: 'free', pos: place(a.pos) } : { ...a, cell: cellId.get(a.cell)! };
    return { ...newNode(nodeId.get(n.key)!, n.type && index.nodeTypes.has(n.type) ? n.type : null, anchor, n.name), limits: n.limits ?? {}, things: n.things ?? [], resources: n.resources ?? {}, shuffle: n.shuffle ?? null };
  });
  const channels: Channel[] = layout.channels
    .filter((c) => nodeId.has(c.from) && nodeId.has(c.to))
    .map((c) => ({ id: ids.numbered('channel', base), type: c.type && index.channelTypes.has(c.type) ? c.type : null, from: nodeId.get(c.from)!, to: nodeId.get(c.to)!, shown: c.shown }));
  const next = withZone(doc, zone.id, (z) => ({ ...z, cells: [...z.cells, ...cells], nodes: [...z.nodes, ...nodes], channels: [...z.channels, ...channels] }));
  return { doc: next, select: [...cells.map((c) => c.id), ...nodes.filter((n) => n.anchor.at === 'free').map((n) => n.id)] };
}

/** When a cell goes, its corner and edge nodes move to another cell that has the same corner or edge, if any. */
function reanchor(zone: Zone, gone: Set<string>): BoardNode[] {
  const keep = zone.cells.filter((c) => !gone.has(c.id));
  const out: BoardNode[] = [];
  for (const n of zone.nodes) {
    const a = n.anchor;
    if (a.at === 'free' || !gone.has(a.cell)) {
      out.push(n);
      continue;
    }
    if (a.at === 'center') continue;
    const key = ptKey(nodePos(zone, n));
    let found: Anchor | null = null;
    for (const c of keep) {
      const i = a.at === 'vertex' ? c.points.findIndex((p) => ptKey(p) === key) : c.points.findIndex((_, k) => ptKey(edgeMidpoint(c.points, k)) === key);
      if (i >= 0) {
        found = { at: a.at, cell: c.id, index: i };
        break;
      }
    }
    if (found) out.push({ ...n, anchor: found });
  }
  return out;
}

// ---------------------------------------------------------------------------------

export function applyOp(doc: BoardDoc, op: BoardOp): OpResult {
  const index = indexOf(doc);
  switch (op.op) {
    case 'add-zone': {
      const ids = new Ids(doc);
      const name = op.name.trim() || 'Zone';
      if (op.rect.w <= 0 || op.rect.h <= 0) throw new OpError('A zone needs a width and a height.');
      const zone: Zone = newZone(ids.named('zone', name), name, op.rect);
      return { doc: { ...doc, zones: [...doc.zones, zone] }, select: [zone.id] };
    }

    case 'set-zone': {
      const zone = zoneOrThrow(doc, op.id);
      let next = { ...zone };
      if (op.name !== undefined) next.name = op.name.trim() || zone.name;
      if (op.perSeat !== undefined) next.perSeat = op.perSeat;
      if (op.art !== undefined) {
        if (op.art !== null && !index.assets.has(op.art) && !index.components.has(op.art)) throw new OpError(`${op.art} is not an asset or a component.`);
        next.art = op.art;
      }
      if (op.rect) {
        if (op.rect.w <= 0 || op.rect.h <= 0) throw new OpError('A zone needs a width and a height.');
        const d: Pt = [op.rect.x - zone.rect.x, op.rect.y - zone.rect.y];
        next = { ...next, rect: op.rect, cells: zone.cells.map((c) => moveCell(c, d)), nodes: zone.nodes.map((n) => moveNode(n, d)) };
      }
      return { doc: withZone(doc, op.id, () => next) };
    }

    case 'move': {
      const sel = new Set(op.ids);
      const d: Pt = [op.dx, op.dy];
      doc = moveSeatCopies(doc, op.ids, (c) => ({ ...c, x: c.x + op.dx, y: c.y + op.dy }));
      let next: BoardDoc = {
        ...doc,
        zones: doc.zones.map((z) => {
          if (sel.has(z.id)) return { ...z, rect: { ...z.rect, x: z.rect.x + d[0], y: z.rect.y + d[1] }, cells: z.cells.map((c) => moveCell(c, d)), nodes: z.nodes.map((n) => moveNode(n, d)) };
          if (!z.cells.some((c) => sel.has(c.id)) && !z.nodes.some((n) => sel.has(n.id))) return z;
          return { ...z, cells: z.cells.map((c) => (sel.has(c.id) ? moveCell(c, d) : c)), nodes: z.nodes.map((n) => (sel.has(n.id) ? moveNode(n, d) : n)) };
        }),
      };
      next = rehome(next, op.ids);
      return { doc: next };
    }

    case 'rotate': {
      const copies = op.ids.filter((id) => parseSeatCopyId(id));
      if (copies.length) {
        // A seat's copy of a zone turns about its own middle.
        const turned = moveSeatCopies(doc, copies, (c) => ({ ...c, degrees: (((c.degrees + op.degrees) % 360) + 360) % 360 }));
        if (copies.length === op.ids.length) return { doc: turned };
        doc = turned;
      }
      const sel = new Set(op.ids);
      const pts: Pt[] = [];
      for (const z of doc.zones) {
        for (const c of z.cells) if (sel.has(c.id)) pts.push(...c.points);
        for (const n of z.nodes) if (sel.has(n.id) && n.anchor.at === 'free') pts.push(n.anchor.pos);
      }
      if (pts.length === 0) throw new OpError('Select cells or free nodes to turn.');
      const centre = rectCentre(bounds(pts));
      const next: BoardDoc = {
        ...doc,
        zones: doc.zones.map((z) => ({
          ...z,
          cells: z.cells.map((c) => (sel.has(c.id) ? { ...c, points: c.points.map((p) => rotate(p, centre, op.degrees)) } : c)),
          nodes: z.nodes.map((n) => (sel.has(n.id) && n.anchor.at === 'free' ? { ...n, anchor: { at: 'free', pos: rotate(n.anchor.pos, centre, op.degrees) } } : n)),
        })),
      };
      return { doc: rehome(next, op.ids) };
    }

    case 'delete': {
      const sel = new Set(op.ids);
      let next: BoardDoc = {
        ...doc,
        zones: doc.zones
          .filter((z) => !sel.has(z.id))
          .map((z) => {
            const goneCells = new Set(z.cells.filter((c) => sel.has(c.id)).map((c) => c.id));
            const nodes = reanchor(z, goneCells).filter((n) => !sel.has(n.id));
            return { ...z, cells: z.cells.filter((c) => !goneCells.has(c.id)), nodes, channels: z.channels.filter((c) => !sel.has(c.id)) };
          }),
      };
      next = settleChannels(next).doc;
      // Stages and game-end conditions may name nodes that went.
      const left = indexOf(next).entities;
      const gone = new Set([...index.entities.keys()].filter((id) => !left.has(id)));
      return { doc: dropIds(next, gone), select: [] };
    }

    case 'duplicate': {
      const sel = new Set(op.ids);
      const zones = doc.zones.filter((z) => sel.has(z.id));
      let next = doc;
      const select: string[] = [];
      for (const zone of zones) {
        const ids = new Ids(next);
        const copyId = ids.named('zone', `${zone.name} copy`);
        const copy: Zone = { ...newZone(copyId, `${zone.name} copy`, { ...zone.rect, x: zone.rect.x + op.dx, y: zone.rect.y + op.dy }), perSeat: zone.perSeat, art: zone.art };
        next = { ...next, zones: [...next.zones, copy] };
        const layout = layoutFrom(next, [zone.id], 'layout.copy', 'copy', true);
        const all = [...zone.cells.flatMap((c) => c.points), ...zone.nodes.filter((n) => n.anchor.at === 'free').map((n) => (n.anchor as { pos: Pt }).pos)];
        if (all.length) {
          const b = bounds(all);
          next = placeLayout(next, layout, [b.x + b.w / 2 + op.dx, b.y + b.h / 2 + op.dy], 0, copyId).doc;
        }
        select.push(copyId);
      }
      const rest = op.ids.filter((id) => !zones.some((z) => z.id === id));
      if (rest.length) {
        const layout = layoutFrom(doc, rest, 'layout.copy', 'copy', true);
        const { cells, nodes } = collect(doc, rest);
        const pts = [...cells.flatMap((c) => c.cell.points), ...nodes.filter((n) => n.node.anchor.at === 'free').map((n) => nodePos(n.zone, n.node))];
        const b = bounds(pts);
        const target: Pt = [b.x + b.w / 2 + op.dx, b.y + b.h / 2 + op.dy];
        const home = cells[0]?.zone.id ?? nodes[0]?.zone.id;
        const r = placeLayout(next, layout, target, 0, zoneAt(next, target)?.id ?? home);
        next = r.doc;
        select.push(...(r.select ?? []));
      }
      return { doc: next, select };
    }

    case 'add-cell': {
      if (op.points.length < 3) throw new OpError('A cell needs at least three corners.');
      const zone = zoneAt(doc, centroid(op.points));
      if (!zone) throw new OpError('Draw cells inside a zone. Draw a zone first (Z).');
      const cell: Cell = { id: new Ids(doc).numbered('cell', zoneBase(zone.id)), points: op.points, fill: null };
      return { doc: withZone(doc, zone.id, (z) => ({ ...z, cells: [...z.cells, cell] })), select: [cell.id] };
    }

    case 'add-node': {
      const a = op.anchor;
      let zone: Zone | undefined;
      if (a.at === 'free') zone = op.zone ? zoneOrThrow(doc, op.zone) : zoneAt(doc, a.pos);
      else {
        const e = index.entities.get(a.cell);
        zone = e?.kind === 'cell' ? e.zone : undefined;
      }
      if (!zone) throw new OpError('Place nodes inside a zone.');
      const z = zone;
      const pos = anchorPos(a, (id) => findCell(z, id));
      const there = z.nodes.find((n) => ptKey(nodePos(z, n)) === ptKey(pos));
      if (there) return { doc, select: [there.id], message: `${there.id} is already there.`, tone: 'info' };
      const node: BoardNode = newNode(new Ids(doc).numbered('node', zoneBase(z.id)), op.type ?? null, a);
      return { doc: withZone(doc, z.id, (x) => ({ ...x, nodes: [...x.nodes, node] })), select: [node.id] };
    }

    case 'add-channel': {
      const from = index.entities.get(op.from);
      const to = index.entities.get(op.to);
      const okEnd = (e: typeof from) => e && (e.kind === 'node' || e.kind === 'zone');
      if (!okEnd(from) || !okEnd(to)) throw new OpError('A channel runs between nodes or zones.');
      if (op.from === op.to) throw new OpError('A channel needs two different ends.');
      const type = op.type ?? null;
      const two = !type || index.channelTypes.get(type)?.direction !== 'one_way';
      const same = doc.zones
        .flatMap((z) => z.channels)
        .find((c) => c.type === type && ((c.from === op.from && c.to === op.to) || (two && c.from === op.to && c.to === op.from)));
      if (same) return { doc, select: [same.id], message: `${same.id} already connects those.`, tone: 'info' };
      const home = from!.kind === 'zone' ? from!.zone : from!.zone;
      const channel: Channel = { id: new Ids(doc).numbered('channel', zoneBase(home.id)), type, from: op.from, to: op.to, shown: true };
      return { doc: withZone(doc, home.id, (z) => ({ ...z, channels: [...z.channels, channel] })), select: [channel.id] };
    }

    case 'set-nodes': {
      const sel = new Set(op.ids);
      if (op.type && !index.nodeTypes.has(op.type)) throw new OpError(`${op.type} is not a node type.`);
      return {
        doc: {
          ...doc,
          zones: doc.zones.map((z) =>
            z.nodes.some((n) => sel.has(n.id))
              ? { ...z, nodes: z.nodes.map((n) => (sel.has(n.id) ? { ...n, ...(op.name !== undefined ? { name: op.name.trim() } : {}), ...(op.type !== undefined ? { type: op.type } : {}) } : n)) }
              : z,
          ),
        },
      };
    }

    case 'set-channels': {
      const sel = new Set(op.ids);
      if (op.type && !index.channelTypes.has(op.type)) throw new OpError(`${op.type} is not a channel type.`);
      return {
        doc: {
          ...doc,
          zones: doc.zones.map((z) =>
            z.channels.some((c) => sel.has(c.id))
              ? { ...z, channels: z.channels.map((c) => (sel.has(c.id) ? { ...c, ...(op.type !== undefined ? { type: op.type } : {}), ...(op.shown !== undefined ? { shown: op.shown } : {}) } : c)) }
              : z,
          ),
        },
      };
    }

    case 'reverse-channel': {
      const e = index.entities.get(op.id);
      if (e?.kind !== 'channel') throw new OpError(`${op.id} is not a channel.`);
      const next = withZone(doc, e.zone.id, (z) => ({ ...z, channels: z.channels.map((c) => (c.id === op.id ? { ...c, from: c.to, to: c.from } : c)) }));
      return { doc: settleChannels(next).doc };
    }

    case 'set-cells': {
      const sel = new Set(op.ids);
      return { doc: { ...doc, zones: doc.zones.map((z) => (z.cells.some((c) => sel.has(c.id)) ? { ...z, cells: z.cells.map((c) => (sel.has(c.id) ? { ...c, fill: op.fill } : c)) } : z)) } };
    }

    case 'add-centre-nodes': {
      const sel = new Set(op.ids);
      const ids = new Ids(doc);
      let added = 0;
      const next: BoardDoc = {
        ...doc,
        zones: doc.zones.map((z) => {
          const want = z.cells.filter((c) => sel.has(c.id) && !z.nodes.some((n) => n.anchor.at === 'center' && n.anchor.cell === c.id));
          if (!want.length) return z;
          added += want.length;
          return { ...z, nodes: [...z.nodes, ...want.map((c) => newNode(ids.numbered('node', zoneBase(z.id)), null, { at: 'center', cell: c.id }))] };
        }),
      };
      return { doc: next, message: added ? `Added ${plural(added, 'centre node')}.` : 'Those cells already have centre nodes.', tone: added ? 'ok' : 'info' };
    }

    case 'rename':
      return rename(doc, op.from, op.to);

    case 'generate': {
      const zone = zoneOrThrow(doc, op.zone);
      let grid;
      try {
        grid = generateGrid(op.spec);
      } catch (e) {
        throw new OpError(e instanceof Error ? e.message : String(e));
      }
      const layout: SavedLayout = {
        id: 'layout.grid',
        name: 'grid',
        cells: grid.cells.map((c) => ({ ...c, fill: null })),
        nodes: grid.nodes.map((n) => ({ ...n, name: '' })),
        channels: grid.channels.map((c) => ({ ...c, shown: true })),
      };
      const r = placeLayout(doc, layout, rectCentre(zone.rect), 0, zone.id);
      const b = bounds(grid.cells.flatMap((c) => c.points));
      const overflow = b.w > zone.rect.w + 1e-6 || b.h > zone.rect.h + 1e-6;
      return {
        doc: r.doc,
        select: r.select?.filter((id) => idKind(id) === 'cell'),
        message: `Generated ${plural(grid.cells.length, 'cell')}, ${plural(grid.nodes.length, 'node')} and ${plural(grid.channels.length, 'channel')} in ${zone.name}.${overflow ? ' The grid is larger than the zone.' : ''}`,
        tone: overflow ? 'warn' : 'ok',
      };
    }

    case 'connect-touching': {
      const sel = new Set(op.ids);
      const ids = new Ids(doc);
      let next = doc;
      let nodesAdded = 0;
      let linked = 0;
      const type = op.type ?? null;
      for (const zone of doc.zones) {
        const cells = zone.cells.filter((c) => sel.has(zone.id) || sel.has(c.id));
        if (cells.length < 2) continue;
        const pairs: [Cell, Cell][] = [];
        for (let i = 0; i < cells.length; i++)
          for (let j = i + 1; j < cells.length; j++) {
            const a = cells[i].points;
            const b = cells[j].points;
            let touch = false;
            for (let p = 0; p < a.length && !touch; p++)
              for (let q = 0; q < b.length && !touch; q++) touch = edgesTouch(a[p], a[(p + 1) % a.length], b[q], b[(q + 1) % b.length]);
            if (touch) pairs.push([cells[i], cells[j]]);
          }
        if (!pairs.length) continue;
        const nodes = [...zone.nodes];
        const centre = new Map<string, string>();
        for (const n of nodes) if (n.anchor.at === 'center') centre.set(n.anchor.cell, n.id);
        const need = (c: Cell) => {
          let nid = centre.get(c.id);
          if (!nid) {
            nid = ids.numbered('node', zoneBase(zone.id));
            nodes.push(newNode(nid, null, { at: 'center', cell: c.id }));
            centre.set(c.id, nid);
            nodesAdded++;
          }
          return nid;
        };
        const existing = doc.zones.flatMap((z) => z.channels);
        const channels = [...zone.channels];
        for (const [a, b] of pairs) {
          const na = need(a);
          const nb = need(b);
          if ([...existing, ...channels].some((c) => c.type === type && ((c.from === na && c.to === nb) || (c.from === nb && c.to === na)))) continue;
          channels.push({ id: ids.numbered('channel', zoneBase(zone.id)), type, from: na, to: nb, shown: true });
          linked++;
        }
        next = withZone(next, zone.id, (z) => ({ ...z, nodes, channels }));
      }
      return {
        doc: next,
        message: linked || nodesAdded ? `Connected touching cells: ${plural(linked, 'channel')} added${nodesAdded ? `, and ${plural(nodesAdded, 'centre node')} for cells that had none` : ''}.` : 'No new connections: the selected cells do not touch, or are already connected.',
        tone: linked ? 'ok' : 'info',
      };
    }

    case 'add-type': {
      const ids = new Ids(doc);
      if (op.kind === 'node') {
        const name = op.name?.trim() || 'New node type';
        const t: NodeType = { id: ids.named('node_type', name), name, color: nextColour([...doc.nodeTypes, ...doc.channelTypes]), holds: 'stack', allow: noRules(), block: noRules(), shuffle: false };
        return { doc: { ...doc, nodeTypes: [...doc.nodeTypes, t] }, select: [t.id] };
      }
      const name = op.name?.trim() || 'New channel type';
      const t: ChannelType = { id: ids.named('channel_type', name), name, color: nextColour([...doc.nodeTypes, ...doc.channelTypes]), direction: 'two_way', angle: 'any', allow: noRules(), block: noRules() };
      return { doc: { ...doc, channelTypes: [...doc.channelTypes, t] }, select: [t.id] };
    }

    case 'set-type': {
      const patch = <T extends { id: string; name: string; color: string }>(t: T): T => ({
        ...t,
        ...(op.name !== undefined ? { name: op.name.trim() || t.name } : {}),
        ...(op.color !== undefined ? { color: op.color } : {}),
        ...('direction' in t && op.direction !== undefined ? { direction: op.direction } : {}),
        ...('angle' in t && op.angle !== undefined ? { angle: op.angle } : {}),
        ...('holds' in t && op.holds !== undefined ? { holds: op.holds } : {}),
        ...('shuffle' in t && op.shuffle !== undefined ? { shuffle: op.shuffle } : {}),
        ...(op.allow !== undefined ? { allow: op.allow } : {}),
        ...(op.block !== undefined ? { block: op.block } : {}),
      });
      if (index.nodeTypes.has(op.id)) return { doc: { ...doc, nodeTypes: doc.nodeTypes.map((t) => (t.id === op.id ? patch(t) : t)) } };
      if (index.channelTypes.has(op.id)) return { doc: { ...doc, channelTypes: doc.channelTypes.map((t) => (t.id === op.id ? patch(t) : t)) } };
      throw new OpError(`${op.id} is not a type.`);
    }

    case 'delete-type': {
      const isNode = index.nodeTypes.has(op.id);
      if (!isNode && !index.channelTypes.has(op.id)) throw new OpError(`${op.id} is not a type.`);
      const clear = <T extends { type: string | null }>(x: T): T => (x.type === op.id ? { ...x, type: null } : x);
      return {
        doc: {
          ...doc,
          nodeTypes: doc.nodeTypes.filter((t) => t.id !== op.id),
          channelTypes: doc.channelTypes.filter((t) => t.id !== op.id),
          zones: doc.zones.map((z) => ({ ...z, nodes: z.nodes.map(clear), channels: z.channels.map(clear) })),
          layouts: doc.layouts.map((l) => ({ ...l, nodes: l.nodes.map(clear), channels: l.channels.map(clear) })),
          rules: dropRuleOwners(doc.rules, new Set([op.id])),
        },
        select: [],
      };
    }

    case 'save-layout': {
      const name = op.name.trim() || 'Saved layout';
      const layout = layoutFrom(doc, op.ids, new Ids(doc).named('layout', name), name);
      return { doc: { ...doc, layouts: [...doc.layouts, layout] }, message: `Saved ${plural(layout.cells.length, 'cell')} and ${plural(layout.nodes.length, 'node')} as “${name}” (${layout.id}).`, tone: 'ok' };
    }

    case 'set-layout':
      return { doc: { ...doc, layouts: doc.layouts.map((l) => (l.id === op.id ? { ...l, name: op.name.trim() || l.name } : l)) } };

    case 'delete-layout':
      return { doc: { ...doc, layouts: doc.layouts.filter((l) => l.id !== op.id) }, select: [] };

    case 'place-layout': {
      const layout = doc.layouts.find((l) => l.id === op.layout);
      if (!layout) throw new OpError(`${op.layout} is not a saved layout.`);
      return placeLayout(doc, layout, op.at, op.degrees);
    }

    case 'import-layout': {
      const ids = new Ids(doc);
      const nodeTypes = [...doc.nodeTypes];
      const channelTypes = [...doc.channelTypes];
      for (const t of op.types) {
        if (index.ids.has(t.id)) continue;
        if (idKind(t.id) === 'node_type') nodeTypes.push(t as NodeType);
        else if (idKind(t.id) === 'channel_type') channelTypes.push(t as ChannelType);
      }
      const id = ids.has(op.layout.id) ? ids.named('layout', op.layout.name) : op.layout.id;
      const layout = { ...op.layout, id };
      return { doc: { ...doc, nodeTypes, channelTypes, layouts: [...doc.layouts, layout] }, select: [id], message: `Copied “${layout.name}” into the project as ${id}.`, tone: 'ok' };
    }

    case 'import-channel-type': {
      const ids = new Ids(doc);
      const id = ids.has(op.type.id) ? ids.named('channel_type', op.type.name) : op.type.id;
      return { doc: { ...doc, channelTypes: [...doc.channelTypes, { ...op.type, id }] }, select: [id], message: `Copied the channel type “${op.type.name}” into the project as ${id}.`, tone: 'ok' };
    }

    default:
      if (THING_OPS.has(op.op)) return applyThingOp(doc, op as ThingOp);
      if (TIME_OPS.has(op.op)) return applyTimeOp(doc, op as TimeOp);
      if (RULES_OPS.has(op.op)) return applyRulesOp(doc, op as RulesOp);
      throw new OpError(`Unknown edit: ${(op as { op: string }).op}.`);
  }
}

/** Moves or turns seats' copies of per-seat zones (IDs such as zone.player_area@2). */
function moveSeatCopies(doc: BoardDoc, ids: readonly string[], f: (c: { x: number; y: number; degrees: number }) => { x: number; y: number; degrees: number }): BoardDoc {
  const bySeat = new Map<string, number[]>();
  for (const id of ids) {
    const c = parseSeatCopyId(id);
    if (c && c.seat >= 2) bySeat.set(c.zone, [...(bySeat.get(c.zone) ?? []), c.seat]);
  }
  if (bySeat.size === 0) return doc;
  return {
    ...doc,
    zones: doc.zones.map((z) => {
      const seats = bySeat.get(z.id);
      if (!seats || !z.perSeat) return z;
      const last = Math.max(...seats, z.seatCopies.length + 1);
      // Every seat up to the last one moved gets a place of its own, so the ones before it stay where they are.
      const seatCopies = Array.from({ length: last - 1 }, (_, i) => seatCopyAt(z, i + 2)).map((c, i) => (seats.includes(i + 2) ? f(c) : c));
      return { ...z, seatCopies };
    }),
  };
}

/** Cells and free nodes that were moved into another zone join that zone, with their nodes and channels. */
function rehome(doc: BoardDoc, ids: readonly string[]): BoardDoc {
  const sel = new Set(ids);
  let next = doc;
  let changed = false;
  for (const zone of doc.zones) {
    if (sel.has(zone.id)) continue;
    for (const cell of zone.cells) {
      if (!sel.has(cell.id)) continue;
      const target = zoneAt(next, centroid(cell.points));
      if (!target || target.id === zone.id) continue;
      const from = next.zones.find((z) => z.id === zone.id)!;
      const riders = from.nodes.filter((n) => n.anchor.at !== 'free' && n.anchor.cell === cell.id);
      next = withZone(next, zone.id, (z) => ({ ...z, cells: z.cells.filter((c) => c.id !== cell.id), nodes: z.nodes.filter((n) => !riders.includes(n)) }));
      next = withZone(next, target.id, (z) => ({ ...z, cells: [...z.cells, cell], nodes: [...z.nodes, ...riders] }));
      changed = true;
    }
    for (const node of zone.nodes) {
      if (!sel.has(node.id) || node.anchor.at !== 'free') continue;
      const target = zoneAt(next, node.anchor.pos);
      if (!target || target.id === zone.id) continue;
      next = withZone(next, zone.id, (z) => ({ ...z, nodes: z.nodes.filter((n) => n.id !== node.id) }));
      next = withZone(next, target.id, (z) => ({ ...z, nodes: [...z.nodes, node] }));
      changed = true;
    }
  }
  return changed ? settleChannels(next).doc : doc;
}

/**
 * Renames an ID and every reference to it (the reference fields are listed in
 * `refs.ts`). Renaming a kind of one's own renames its components too, since their IDs
 * start with the kind's name.
 */
function rename(doc: BoardDoc, from: string, to: string): OpResult {
  const index = indexOf(doc);
  if (!index.ids.has(from) || doc.reserved.includes(from)) throw new OpError(`${from} does not exist.`);
  if (from === to) return { doc };
  if (isBuiltinKind(from)) throw new OpError('The built-in kinds cannot be renamed.');
  const taken = new Set(index.ids);
  taken.delete(from);
  const problem = idProblem(to, taken, idKind(from));
  if (problem) throw new OpError(problem);
  const map = new Map([[from, to]]);
  if (idKind(from) === 'kind') {
    if (isBuiltinKind(to)) throw new OpError(`${componentKind(to)} cannot be a kind's name: other IDs start with it.`);
    const problem = newKindProblem(to);
    if (problem) throw new OpError(problem);
    const oldKind = componentKind(from);
    const newKind = componentKind(to);
    for (const t of doc.templates)
      if (t.kind === from)
        for (const c of t.components) {
          const next = `${newKind}.${c.id.slice(oldKind.length + 1)}`;
          if (taken.has(next)) throw new OpError(`${next} is already used, so the kind's components cannot follow it.`);
          map.set(c.id, next);
        }
  }
  const renamed = mapIds(doc, (id) => map.get(id) ?? id);
  const more = map.size - 1;
  return { doc: renamed, select: [to], message: `Renamed ${from} to ${to}${more ? `, and its ${plural(more, 'component')}` : ''}.`, tone: 'ok' };
}

/** The types a saved layout uses, for copying it into the app's library with them. */
export function layoutTypes(doc: BoardDoc, layout: SavedLayout): (NodeType | ChannelType)[] {
  const index = indexOf(doc);
  const out = new Map<string, NodeType | ChannelType>();
  for (const n of layout.nodes) if (n.type && index.nodeTypes.has(n.type)) out.set(n.type, index.nodeTypes.get(n.type)!);
  for (const c of layout.channels) if (c.type && index.channelTypes.has(c.type)) out.set(c.type, index.channelTypes.get(c.type)!);
  return [...out.values()];
}
