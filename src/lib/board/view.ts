import type { Selection } from '../store';
import type { BrokenFile } from './files';
import { bounds, type Pt, type Rect } from './geometry';
import type { Library } from './library';
import { cellFill, describe, indexOf, nodeCells, nodePos, parseSeatCopyId, seatCopyAt, type Angle, type BoardDoc, type Direction } from './model';
import type { Holding, Limit, Rules, StartThing } from '../things/model';
import type { Unit } from './units';

/**
 * The board as the panels see it: plain data that can be sent to a panel in a window of
 * its own. Lists for the project tree, and the details of what is selected.
 */

export interface BoardPanelView {
  zones: { id: string; name: string; cells: number; nodes: number; channels: number }[];
  nodeTypes: { id: string; name: string; color: string; uses: number }[];
  channelTypes: { id: string; name: string; color: string; direction: Direction; angle: Angle; uses: number }[];
  layouts: { id: string; name: string; cells: number; nodes: number; channels: number }[];
  broken: BrokenFile[];
  library: {
    layouts: { file: string; id: string; name: string; cells: number; nodes: number; channels: number }[];
    channelTypes: { file: string; id: string; name: string; color: string; direction: Direction; angle: Angle }[];
  };
}

export interface ChannelEnd {
  id: string;
  label: string;
}

export type SelectionDetail =
  | { kind: 'zone'; id: string; name: string; rect: Rect; cells: number; nodes: number; channels: number; perSeat: boolean; art: string | null }
  | { kind: 'seat-copy'; id: string; zone: string; zoneName: string; seat: number; x: number; y: number; degrees: number }
  | { kind: 'cell'; id: string; zone: string; zoneName: string; corners: number; size: { w: number; h: number }; fill: string | null; shownFill: string | null; centreNode: string | null; nodes: string[] }
  | {
      kind: 'node';
      id: string;
      name: string;
      type: string | null;
      zone: string;
      zoneName: string;
      perSeat: boolean;
      placement: string;
      free: boolean;
      pos: Pt;
      cells: string[];
      channels: { id: string; other: ChannelEnd }[];
      holds: Holding;
      things: StartThing[];
      resources: Record<string, number>;
      limits: Record<string, Limit>;
      /** Shuffled at the start: its own setting, or null for its type's. */
      shuffle: boolean | null;
      typeShuffle: boolean;
    }
  | { kind: 'channel'; id: string; type: string | null; from: ChannelEnd; to: ChannelEnd; shown: boolean; oneWay: boolean; crossZone: boolean }
  | { kind: 'many'; zones: string[]; cells: string[]; nodes: string[]; channels: string[]; nodeType: string | null | 'mixed'; channelType: string | null | 'mixed' }
  | { kind: 'node-type'; id: string; name: string; color: string; uses: number; holds: Holding; allow: Rules; block: Rules; shuffle: boolean }
  | { kind: 'channel-type'; id: string; name: string; color: string; direction: Direction; angle: Angle; uses: number; allow: Rules; block: Rules }
  | { kind: 'layout'; id: string; name: string; cells: number; nodes: number; channels: number }
  | { kind: 'library-layout'; file: string; id: string; name: string; cells: number; nodes: number; channels: number; types: string[] }
  | { kind: 'library-channel-type'; file: string; id: string; name: string; color: string; direction: Direction; angle: Angle }
  | { kind: 'missing' };

function placement(doc: BoardDoc, id: string): string {
  const e = indexOf(doc).entities.get(id);
  if (e?.kind !== 'node') return '';
  const a = e.node.anchor;
  if (a.at === 'free') return 'Free (on no cell’s centre, edge or corner)';
  if (a.at === 'center') return `Centre of ${a.cell}`;
  if (a.at === 'edge') return `Edge ${a.index + 1} of ${a.cell}`;
  return `Corner ${a.index + 1} of ${a.cell}`;
}

function common<T>(values: T[]): T | 'mixed' | null {
  if (values.length === 0) return null;
  return values.every((v) => v === values[0]) ? values[0] : 'mixed';
}

export function boardPanelView(doc: BoardDoc, broken: BrokenFile[], library: Library, selection: Selection, _unit: Unit): { view: BoardPanelView; detail: SelectionDetail | null } {
  const index = indexOf(doc);
  const nodeUses = new Map<string, number>();
  const channelUses = new Map<string, number>();
  for (const z of doc.zones) {
    for (const n of z.nodes) if (n.type) nodeUses.set(n.type, (nodeUses.get(n.type) ?? 0) + 1);
    for (const c of z.channels) if (c.type) channelUses.set(c.type, (channelUses.get(c.type) ?? 0) + 1);
  }
  const view: BoardPanelView = {
    zones: doc.zones.map((z) => ({ id: z.id, name: z.name, cells: z.cells.length, nodes: z.nodes.length, channels: z.channels.length })),
    nodeTypes: doc.nodeTypes.map((t) => ({ ...t, uses: nodeUses.get(t.id) ?? 0 })),
    channelTypes: doc.channelTypes.map((t) => ({ ...t, uses: channelUses.get(t.id) ?? 0 })),
    layouts: doc.layouts.map((l) => ({ id: l.id, name: l.name, cells: l.cells.length, nodes: l.nodes.length, channels: l.channels.length })),
    broken,
    library: {
      layouts: library.layouts.map((l) => ({ file: l.file, id: l.layout.id, name: l.layout.name, cells: l.layout.cells.length, nodes: l.layout.nodes.length, channels: l.layout.channels.length })),
      channelTypes: library.channelTypes.map((t) => ({ file: t.file, ...t.type })),
    },
  };

  let detail: SelectionDetail | null = null;
  const sel = selection;
  if (sel?.kind === 'board') {
    const ents = sel.ids.map((id) => index.entities.get(id)).filter((e) => !!e);
    const copy = sel.ids.length === 1 ? parseSeatCopyId(sel.ids[0]) : null;
    const copyZone = copy ? index.entities.get(copy.zone) : undefined;
    if (copy && copyZone?.kind === 'zone') {
      const at = seatCopyAt(copyZone.zone, copy.seat);
      detail = { kind: 'seat-copy', id: sel.ids[0], zone: copyZone.zone.id, zoneName: copyZone.zone.name, seat: copy.seat, x: at.x, y: at.y, degrees: at.degrees };
    } else if (ents.length === 0) detail = sel.ids.length ? { kind: 'missing' } : null;
    else if (ents.length === 1) {
      const e = ents[0];
      if (e.kind === 'zone') {
        const z = e.zone;
        detail = { kind: 'zone', id: z.id, name: z.name, rect: z.rect, cells: z.cells.length, nodes: z.nodes.length, channels: z.channels.length, perSeat: z.perSeat, art: z.art };
      } else if (e.kind === 'cell') {
        const { zone, cell } = e;
        const b = bounds(cell.points);
        const centre = zone.nodes.find((n) => n.anchor.at === 'center' && n.anchor.cell === cell.id);
        detail = {
          kind: 'cell',
          id: cell.id,
          zone: zone.id,
          zoneName: zone.name,
          corners: cell.points.length,
          size: { w: b.w, h: b.h },
          fill: cell.fill,
          shownFill: cellFill(doc, zone, cell),
          centreNode: centre?.id ?? null,
          nodes: zone.nodes.filter((n) => n.anchor.at !== 'free' && n.anchor.cell === cell.id).map((n) => n.id),
        };
      } else if (e.kind === 'node') {
        const { zone, node } = e;
        const channels = doc.zones
          .flatMap((z) => z.channels)
          .filter((c) => c.from === node.id || c.to === node.id)
          .map((c) => {
            const other = c.from === node.id ? c.to : c.from;
            return { id: c.id, other: { id: other, label: describe(doc, other) } };
          });
        detail = {
          kind: 'node',
          id: node.id,
          name: node.name,
          type: node.type,
          zone: zone.id,
          zoneName: zone.name,
          perSeat: zone.perSeat,
          placement: placement(doc, node.id),
          free: node.anchor.at === 'free',
          pos: nodePos(zone, node),
          cells: nodeCells(zone, node),
          channels,
          holds: (node.type && index.nodeTypes.get(node.type)?.holds) || 'stack',
          things: node.things,
          resources: node.resources,
          limits: node.limits,
          shuffle: node.shuffle,
          typeShuffle: (node.type && index.nodeTypes.get(node.type)?.shuffle) || false,
        };
      } else {
        const c = e.channel;
        const zoneOf = (id: string) => {
          const x = index.entities.get(id);
          return x && (x.kind === 'node' || x.kind === 'zone') ? x.zone.id : null;
        };
        detail = {
          kind: 'channel',
          id: c.id,
          type: c.type,
          from: { id: c.from, label: describe(doc, c.from) },
          to: { id: c.to, label: describe(doc, c.to) },
          shown: c.shown,
          oneWay: !!c.type && index.channelTypes.get(c.type)?.direction === 'one_way',
          crossZone: zoneOf(c.from) !== zoneOf(c.to),
        };
      }
    } else {
      const by = (k: string) => ents.filter((e) => e.kind === k);
      const nodes = by('node') as Extract<(typeof ents)[number], { kind: 'node' }>[];
      const channels = by('channel') as Extract<(typeof ents)[number], { kind: 'channel' }>[];
      detail = {
        kind: 'many',
        zones: by('zone').map((e) => (e as { zone: { id: string } }).zone.id),
        cells: (by('cell') as Extract<(typeof ents)[number], { kind: 'cell' }>[]).map((e) => e.cell.id),
        nodes: nodes.map((e) => e.node.id),
        channels: channels.map((e) => e.channel.id),
        nodeType: common(nodes.map((e) => e.node.type)),
        channelType: common(channels.map((e) => e.channel.type)),
      };
    }
  } else if (sel?.kind === 'type') {
    const nt = index.nodeTypes.get(sel.id);
    const ct = index.channelTypes.get(sel.id);
    if (nt) detail = { kind: 'node-type', ...nt, uses: nodeUses.get(nt.id) ?? 0 };
    else if (ct) detail = { kind: 'channel-type', ...ct, uses: channelUses.get(ct.id) ?? 0 };
    else detail = { kind: 'missing' };
  } else if (sel?.kind === 'layout') {
    const l = doc.layouts.find((x) => x.id === sel.id);
    detail = l ? { kind: 'layout', id: l.id, name: l.name, cells: l.cells.length, nodes: l.nodes.length, channels: l.channels.length } : { kind: 'missing' };
  } else if (sel?.kind === 'library') {
    const l = library.layouts.find((x) => x.file === sel.file);
    const t = library.channelTypes.find((x) => x.file === sel.file);
    if (l)
      detail = {
        kind: 'library-layout',
        file: l.file,
        id: l.layout.id,
        name: l.layout.name,
        cells: l.layout.cells.length,
        nodes: l.layout.nodes.length,
        channels: l.layout.channels.length,
        types: l.types.map((x) => x.name),
      };
    else if (t) detail = { kind: 'library-channel-type', file: t.file, ...t.type };
    else detail = { kind: 'missing' };
  }
  return { view, detail };
}
