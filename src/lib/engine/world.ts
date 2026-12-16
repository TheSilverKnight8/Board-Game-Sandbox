import { indexOf, type BoardDoc, type BoardNode, type Channel, type ChannelType, type NodeType, type Zone } from '../board/model';
import { admits, type Component, type Holding, type Players, type Template } from '../things/model';
import { flatStages, type Stage } from '../time/model';
import type { Program } from '../lang/program';
import { parsePlace, placeOf, propKey, type Change, type GameState, type Place, type Thing } from './types';

/**
 * What the engine reads from the design, looked up once per playtest: nodes with their
 * zones and types, channels, components and stages. The design is not changed by play.
 */

export interface NodeInfo {
  node: BoardNode;
  zone: Zone;
  perSeat: boolean;
  type: NodeType | null;
  holds: Holding;
}

export interface World {
  doc: BoardDoc;
  players: Players;
  seats: number;
  nodes: Map<string, NodeInfo>;
  channels: { channel: Channel; type: ChannelType | null }[];
  components: Map<string, { component: Component; template: Template }>;
  stages: Map<string, { stage: Stage; parent: string | null; depth: number }>;
  /** The rules, checked, or null when there are none or they have errors (Stage 5). */
  prog: Program | null;
}

export function makeWorld(doc: BoardDoc, players: Players, seats: number, prog: Program | null = null): World {
  const index = indexOf(doc);
  const nodes = new Map<string, NodeInfo>();
  for (const zone of doc.zones)
    for (const node of zone.nodes) {
      const type = node.type ? (index.nodeTypes.get(node.type) ?? null) : null;
      nodes.set(node.id, { node, zone, perSeat: zone.perSeat, type, holds: type?.holds ?? 'stack' });
    }
  const channels = doc.zones.flatMap((z) => z.channels.map((channel) => ({ channel, type: channel.type ? (index.channelTypes.get(channel.type) ?? null) : null })));
  const stages = new Map(flatStages(doc.stages).map((x) => [x.stage.id, { stage: x.stage, parent: x.parent?.id ?? null, depth: x.depth }]));
  return { doc, players, seats, nodes, channels, components: index.components, stages, prog };
}

/** Every place of a node: one, or one per seat in play for a node in a per-seat zone. */
export function placesOf(w: World, node: string): Place[] {
  const info = w.nodes.get(node);
  if (!info) return [];
  if (!info.perSeat) return [node];
  return Array.from({ length: w.seats }, (_, i) => placeOf(node, i + 1));
}

/** The place of a node for a seat: its own copy in a per-seat zone, else the node itself. */
export function placeFor(w: World, node: string, seat: number | null): Place {
  return w.nodes.get(node)?.perSeat && seat !== null ? placeOf(node, seat) : node;
}

export function nodeOf(w: World, place: Place): NodeInfo | undefined {
  return w.nodes.get(parsePlace(place).node);
}

export const seatName = (w: World, seat: number | null) => (seat === null ? 'No one' : (w.players.seats[seat - 1]?.name ?? `Seat ${seat}`));

export function placeName(w: World, place: Place): string {
  const { node, seat } = parsePlace(place);
  const info = w.nodes.get(node);
  const name = info?.node.name || node;
  return seat === null ? name : `${name} (${seatName(w, seat)})`;
}

export function thingLabel(w: World, t: Thing): string {
  const c = w.components.get(t.component);
  return `${c?.component.name || t.component} (${t.id})`;
}

// ---------------------------------------------------------------------------------
// What the design allows

/** Why a node's type does not take a thing, or null when it does. */
export function refusedBy(w: World, place: Place, t: Thing): string | null {
  const info = nodeOf(w, place);
  const c = w.components.get(t.component);
  if (!info || !c) return `${place} is not a node.`;
  if (info.type && !admits(info.type.allow, info.type.block, c.template.kind, c.component.id, c.component.tags)) return `${info.type.name} nodes do not take ${c.component.name || c.component.id}.`;
  return null;
}

/**
 * The channel a thing (or a resource, with `t` null) may travel along from one place to
 * another, or why there is none. An end of a channel matches a node, or any node of a
 * zone. Where both ends are in per-seat zones, the channel runs inside each seat's own
 * copies; between a per-seat zone and a shared one, it serves every seat.
 */
export function channelFor(w: World, from: Place, to: Place, t: Thing | null): { channel: Channel } | { why: string } {
  const a = parsePlace(from);
  const b = parsePlace(to);
  const na = w.nodes.get(a.node);
  const nb = w.nodes.get(b.node);
  if (!na || !nb) return { why: 'That is not a node.' };
  const matches = (end: string, n: NodeInfo) => end === n.node.id || end === n.zone.id;
  const perSeatEnd = (end: string) => {
    const e = indexOf(w.doc).entities.get(end);
    return e?.kind === 'zone' ? e.zone.perSeat : e?.kind === 'node' ? e.zone.perSeat : false;
  };
  let blocked: string | null = null;
  let oneWay = false;
  for (const { channel, type } of w.channels) {
    const forward = matches(channel.from, na) && matches(channel.to, nb);
    const back = matches(channel.from, nb) && matches(channel.to, na);
    if (!forward && !back) continue;
    if (perSeatEnd(channel.from) && perSeatEnd(channel.to) && a.seat !== b.seat) continue;
    if (!forward && type?.direction === 'one_way') {
      oneWay = true;
      continue;
    }
    if (t && type) {
      const c = w.components.get(t.component);
      if (c && !admits(type.allow, type.block, c.template.kind, c.component.id, c.component.tags)) {
        blocked = `${type.name} channels do not carry ${c.component.name || c.component.id}.`;
        continue;
      }
    }
    return { channel };
  }
  if (blocked) return { why: blocked };
  if (oneWay) return { why: `The channel from ${placeName(w, to)} to ${placeName(w, from)} runs one way only.` };
  return { why: `No channel joins ${placeName(w, from)} to ${placeName(w, to)}.` };
}

/** Why a count would break a node's limits, or null when it keeps inside them. */
export function outOfLimits(w: World, place: Place, resource: string, value: number): string | null {
  const info = nodeOf(w, place);
  const lim = info?.node.limits[resource];
  const name = w.doc.resources.find((r) => r.id === resource)?.name ?? resource;
  if (lim?.min != null && value < lim.min) return `${placeName(w, place)} cannot have less than ${lim.min} ${name}.`;
  if (lim?.max != null && value > lim.max) return `${placeName(w, place)} cannot have more than ${lim.max} ${name}.`;
  return null;
}

// ---------------------------------------------------------------------------------
// Changes

export const countOf = (s: GameState, place: Place, resource: string) => s.counts[place]?.[resource] ?? 0;

function setCount(s: GameState, place: Place, resource: string, value: number): GameState {
  return { ...s, counts: { ...s.counts, [place]: { ...s.counts[place], [resource]: value } } };
}

/** Applies a change that is known to fit. */
export function applyChange(s: GameState, ch: Change): GameState {
  switch (ch.kind) {
    case 'move': {
      const from = (s.places[ch.from] ?? []).filter((id) => id !== ch.thing);
      const base = ch.from === ch.to ? from : (s.places[ch.to] ?? []);
      const at = Math.max(0, Math.min(ch.at, base.length));
      const to = [...base.slice(0, at), ch.thing, ...base.slice(at)];
      const thing = ch.owner ? { ...s.things[ch.thing], owner: ch.owner[1] } : s.things[ch.thing];
      return { ...s, places: { ...s.places, [ch.from]: from, [ch.to]: to }, where: { ...s.where, [ch.thing]: ch.to }, things: { ...s.things, [ch.thing]: thing } };
    }
    case 'face':
      return { ...s, things: { ...s.things, [ch.thing]: { ...s.things[ch.thing], face: ch.to } } };
    case 'shuffle':
      return { ...s, places: { ...s.places, [ch.place]: ch.after } };
    case 'count':
      return setCount(s, ch.place, ch.resource, ch.to);
    case 'transfer': {
      const after = setCount(s, ch.from, ch.resource, countOf(s, ch.from, ch.resource) - ch.amount);
      return setCount(after, ch.to, ch.resource, countOf(after, ch.to, ch.resource) + ch.amount);
    }
    case 'owner':
      return { ...s, things: { ...s.things, [ch.thing]: { ...s.things[ch.thing], owner: ch.to } } };
    case 'prop':
      return { ...s, props: { ...s.props, [propKey(ch.target, ch.name)]: ch.to } };
  }
}

/**
 * Whether a change still fits the state, for an action resolving after responses or a
 * secret one being revealed: its thing is where it was, its face is as it was, and its
 * counts keep inside their limits. Returns why not, or null.
 */
export function misfit(w: World, s: GameState, ch: Change): string | null {
  switch (ch.kind) {
    case 'move':
      return s.where[ch.thing] === ch.from ? null : `${ch.thing} is no longer in ${placeName(w, ch.from)}.`;
    case 'face':
      return s.things[ch.thing]?.face === ch.from ? null : `${ch.thing} is no longer on its ${ch.from} face.`;
    case 'shuffle': {
      const now = [...(s.places[ch.place] ?? [])].sort().join();
      return now === [...ch.before].sort().join() ? null : `${placeName(w, ch.place)} no longer holds the same things.`;
    }
    case 'count': {
      const delta = ch.to - ch.from;
      return ch.free ? null : outOfLimits(w, ch.place, ch.resource, countOf(s, ch.place, ch.resource) + delta);
    }
    case 'transfer':
      return ch.free ? null : (outOfLimits(w, ch.from, ch.resource, countOf(s, ch.from, ch.resource) - ch.amount) ?? outOfLimits(w, ch.to, ch.resource, countOf(s, ch.to, ch.resource) + ch.amount));
    case 'owner':
      return s.things[ch.thing] && s.things[ch.thing].owner === ch.from ? null : `${ch.thing} no longer has the same owner.`;
    case 'prop':
      return null;
  }
}

/** A change made to fit the state it resolves in: a count change keeps its amount, not its old total. */
export function rebase(s: GameState, ch: Change): Change {
  if (ch.kind === 'count') {
    const now = countOf(s, ch.place, ch.resource);
    return { ...ch, from: now, to: now + (ch.to - ch.from) };
  }
  if (ch.kind === 'shuffle') return { ...ch, before: s.places[ch.place] ?? [], after: ch.after };
  if (ch.kind === 'prop') return { ...ch, from: s.props[propKey(ch.target, ch.name)] ?? ch.from };
  return ch;
}
