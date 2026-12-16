import { indexOf } from '../board/model';
import { actorOf, steppedBack, turnControls, type Role, type World } from '../engine/game';
import { stageOf } from '../engine/time';
import type { EntryKind, Game, Place } from '../engine/types';
import { entryLines, changeWords, seenBy, stateFor, type Viewer } from '../engine/view';
import { countOf, nodeOf, placeName, placesOf, seatName } from '../engine/world';
import { NO_SEAT_COLOR, type Holding } from '../things/model';

/**
 * A playtest as the app holds it (SPEC: Playtest and debug), and as the panels see it:
 * plain data that can be sent to a panel in a window of its own.
 */

/** What the properties panel looks at in a playtest: a place, or one thing (by its ID, known to the main window only). */
export type Inspect = { kind: 'place'; place: Place } | { kind: 'thing'; id: string };

export interface PlaySession {
  /** Each playtest's own number, so the panels can tell a new one. */
  id: number;
  game: Game;
  /** The design as it was when the playtest started: play does not change it. */
  world: World;
  /** Whose view the board shows (Caleb: Everything or one seat's, switchable). */
  viewer: Viewer;
  /** Free move lifts the channel and type checks and the stage's own end of turns (Caleb). */
  free: boolean;
  /** The seat the device is to be passed to, shown over the board; null when none. */
  cover: number | null;
  inspect: Inspect | null;
  /** In a game with no stages, the seat acting in the Everything view. */
  actAs: number;
}

export interface LogLine {
  text: string;
  depth: number;
  kind: EntryKind | 'change' | 'skipped';
}

export interface PlayThingView {
  index: number;
  label: string;
  /** Whether the viewer may know which it is. */
  known: boolean;
  face: string | null;
  owner: string | null;
  faceDown: boolean;
}

export type InspectView =
  | {
      kind: 'place';
      place: Place;
      name: string;
      holds: Holding;
      things: PlayThingView[];
      counts: { resource: string; name: string; color: string; value: number; min: number | null; max: number | null }[];
      /** Resources the place could be given a count of. */
      more: { resource: string; name: string }[];
    }
  | {
      kind: 'thing';
      place: Place;
      placeName: string;
      index: number;
      label: string;
      known: boolean;
      template: string;
      face: string | null;
      /** The faces of its template, for turning it to one or forcing a roll. */
      faces: string[];
      owner: string | null;
      faceDown: boolean;
    };

export interface PlayView {
  id: number;
  seed: string;
  seats: { seat: number; name: string; color: string; out: boolean }[];
  viewer: Viewer;
  free: boolean;
  actAs: number;
  cover: number | null;
  /** Who may act now: the seat whose turn it is, the seat responding, or anyone (a game with no stages). */
  actor: { seat: number | null; role: Role } | null;
  /** The seat the device acts as. */
  acting: number | null;
  /** One line on where the game is. */
  status: string;
  /** The stages being played, from the top. */
  stages: string[];
  controls: { endAction: boolean; takeBack: boolean; pass: boolean; endTurn: boolean; actionsLeft: number | null };
  over: { text: string; winners: string[] } | null;
  steppedBack: boolean;
  cursor: number;
  /** The history log, step by step, in the words the viewer may know. */
  log: { step: number; lines: LogLine[] }[];
  /** The action being made, before End action. */
  draft: { seat: string; lines: string[] } | null;
  /** Every place, for choosing where a forced draw goes. */
  places: { place: Place; label: string }[];
  inspect: InspectView | null;
}

/** The seat the device acts as: the viewer in a seat's view; in the Everything view, whoever may act. */
export function actingSeat(p: PlaySession): number | null {
  if (p.viewer !== 'all') return p.viewer;
  if (p.game.draft) return p.game.draft.seat;
  const who = actorOf(p.world, p.game.steps[p.game.cursor].state);
  if (!who) return null;
  return who.role === 'anyone' ? p.actAs : who.seat;
}

/** The real ID of the thing a viewer sees at a place's index, or null. */
export function thingAt(p: PlaySession, place: Place, index: number): string | null {
  const s = stateFor(p.world, p.game, p.viewer);
  return s.places[place]?.[index] ?? null;
}

export function playView(p: PlaySession): PlayView {
  const w = p.world;
  const g = p.game;
  const base = g.steps[g.cursor].state;
  const shown = stateFor(w, g, p.viewer);
  const who = actorOf(w, base);
  const tc = turnControls(w, g, p.free);
  const seat = (n: number | null) => seatName(w, n);
  const frames = base.time.filter((f) => f.stage);
  const stages = frames.map((f) => stageOf(w, f)?.name ?? f.stage);
  const top = stages[stages.length - 1] ?? null;

  let status: string;
  if (base.over) status = `Game over. ${base.over.text}`;
  else if (base.window) status = `${seat(base.window.responders[0] ?? null)} may respond to ${seat(base.window.seat)}’s action, or pass.`;
  else if (!who || who.role === 'anyone') status = 'The game has no stages yet: any seat may act.';
  else if (who.seat === null) status = 'No one acts now.';
  else {
    const left = tc.actionsLeft === null ? '' : ` · ${tc.actionsLeft} ${tc.actionsLeft === 1 ? 'action' : 'actions'} left`;
    const st = stageOf(w, frames[frames.length - 1]);
    status = st?.actors === 'simultaneous' ? `${seat(who.seat)} acts in ${top}${left}` : `${seat(who.seat)}’s turn in ${top}${left}`;
  }

  const log = g.steps.map((step, i) => {
    const lines: LogLine[] = [];
    for (const e of step.entries) {
      const words = entryLines(w, step.state, e, p.viewer);
      lines.push({ text: words[0], depth: e.depth, kind: e.kind });
      const changes = e.kind === 'sealed' && p.viewer !== 'all' && p.viewer !== e.seat ? 0 : e.changes.length;
      words.slice(1).forEach((text, k) => lines.push({ text, depth: e.depth + 1, kind: k < changes ? 'change' : 'skipped' }));
    }
    return { step: i, lines };
  });

  const d = g.draft;
  const draft = d && (p.viewer === 'all' || p.viewer === d.seat) ? { seat: seat(d.seat), lines: d.changes.map((c, i) => changeWords(w, d.states[i + 1], c, p.viewer)) } : null;
  const acting = actingSeat(p);
  // Pass and End turn are offered to the seat the device acts as, when it is the one to act.
  const mine = !!who && (who.role === 'anyone' || who.seat === acting);

  const places: PlayView['places'] = [];
  for (const [node] of w.nodes) for (const place of placesOf(w, node)) places.push({ place, label: placeName(w, place) });

  return {
    id: p.id,
    seed: g.seed,
    seats: Array.from({ length: g.seats }, (_, i) => ({ seat: i + 1, name: seat(i + 1), color: w.players.seats[i]?.color ?? NO_SEAT_COLOR, out: base.out.includes(i + 1) })),
    viewer: p.viewer,
    free: p.free,
    actAs: p.actAs,
    cover: p.cover,
    actor: who,
    acting,
    status,
    stages,
    controls: {
      endAction: !!d?.changes.length,
      takeBack: !!d?.changes.length,
      pass: tc.pass && !base.over && mine,
      endTurn: tc.endTurn && !!who && who.role === 'turn' && mine,
      actionsLeft: tc.actionsLeft,
    },
    over: base.over ? { text: base.over.text, winners: base.over.winners.map((n) => seat(n)) } : null,
    steppedBack: steppedBack(g),
    cursor: g.cursor,
    log,
    draft,
    places,
    inspect: inspectView(p, shown),
  };
}

function inspectView(p: PlaySession, s: ReturnType<typeof stateFor>): InspectView | null {
  const w = p.world;
  const ins = p.inspect;
  if (!ins) return null;
  const index = indexOf(w.doc);
  const thingView = (id: string, i: number): PlayThingView => {
    const seen = seenBy(w, s, id, p.viewer);
    const c = seen.component ? w.components.get(seen.component) : undefined;
    const tname = index.templates.get(seen.template)?.name ?? 'thing';
    return {
      index: i,
      label: c ? c.component.name || seen.component! : `A ${tname.toLowerCase()} (hidden)`,
      known: !!c,
      face: seen.face,
      owner: seen.owner === null ? null : seatName(w, seen.owner),
      faceDown: seen.faceDown,
    };
  };
  if (ins.kind === 'place') {
    const info = nodeOf(w, ins.place);
    if (!info) return null;
    const counts = Object.keys(s.counts[ins.place] ?? {}).map((r) => {
      const res = index.resources.get(r);
      const lim = info.node.limits[r];
      return { resource: r, name: res?.name ?? r, color: res?.color ?? NO_SEAT_COLOR, value: countOf(s, ins.place, r), min: lim?.min ?? null, max: lim?.max ?? null };
    });
    return {
      kind: 'place',
      place: ins.place,
      name: placeName(w, ins.place),
      holds: info.holds,
      things: (s.places[ins.place] ?? []).map(thingView),
      counts,
      more: w.doc.resources.filter((r) => !counts.some((c) => c.resource === r.id)).map((r) => ({ resource: r.id, name: r.name })),
    };
  }
  const place = s.where[ins.id];
  if (!place) return null;
  const i = (s.places[place] ?? []).indexOf(ins.id);
  const t = thingView(ins.id, i);
  const template = s.things[ins.id].template;
  return {
    kind: 'thing',
    place,
    placeName: placeName(w, place),
    index: i,
    label: t.label,
    known: t.known,
    template: index.templates.get(template)?.name ?? template,
    face: t.face,
    faces: index.templates.get(template)?.faces.map((f) => f.name) ?? [],
    owner: t.owner,
    faceDown: t.faceDown,
  };
}
