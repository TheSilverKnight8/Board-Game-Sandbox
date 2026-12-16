import { indexOf } from '../board/model';
import { actionsFor, actorOf, pendingChange, propertiesOf, steppedBack, turnControls, type Role, type World } from '../engine/game';
import { valueWords } from '../engine/rules';
import { stageOf } from '../engine/time';
import { isRef, type Entry, type EntryKind, type Game, type GameState, type Place, type Ref, type Value } from '../engine/types';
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
  /** Why: it is that seat's turn, or the rules ask it something. */
  coverWhy: 'turn' | 'ask';
  inspect: Inspect | null;
  /** In a game with no stages, the seat acting in the Everything view. */
  actAs: number;
  /** The choices picked so far for the rules' question, before Done (when several are to be chosen). */
  picks: number[];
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

/** A named action offered as a button (Caleb: by hand, plus named actions). */
export interface ActionButton {
  name: string;
  label: string;
  self: Value;
}

/** A property declared by rules, with its value in words. */
export interface PropLine {
  name: string;
  value: string;
}

export type InspectView =
  | {
      kind: 'place';
      place: Place;
      actions: ActionButton[];
      props: PropLine[];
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
      actions: ActionButton[];
      props: PropLine[];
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
  coverWhy: 'turn' | 'ask';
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
  /** While the rules wait for an answer: what led to the question, as this viewer may know it. Null when nothing waits, or when the viewer may not see it. */
  waiting: LogLine[] | null;
  /** Every place, for choosing where a forced draw goes. */
  places: { place: Place; label: string }[];
  inspect: InspectView | null;
  /** Whether the game has rules running (Stage 5). */
  rules: boolean;
  /** The rules' question waiting for an answer (Caleb: the choices marked on the board and listed). */
  ask: {
    seat: number;
    seatName: string;
    prompt: string;
    count: number;
    options: { index: number; label: string; picked: boolean }[];
    /** Whether the device may answer: in a seat's view, only as the seat asked. */
    canAnswer: boolean;
  } | null;
  /** The game's own named actions the acting seat may take now. */
  actions: ActionButton[];
  /** Picks forced for the rules' next rolls and random picks, in order. */
  force: string[];
  /** Properties declared on the game and on the players. */
  props: { game: PropLine[]; seats: { name: string; props: PropLine[] }[] };
}

const propLines = (w: World, s: GameState, v: Ref): PropLine[] => propertiesOf(w, s, v).map((p) => ({ name: p.name.replace(/_/g, ' '), value: valueWords(w, p.value) }));

/** A value as a viewer may know it: a hidden thing is not named. */
function seenWords(w: World, s: GameState, v: Value, viewer: Viewer): string {
  if (!isRef(v) || v.r !== 'thing' || !s.things[v.id]) return valueWords(w, v);
  const seen = seenBy(w, s, v.id, viewer);
  const index = indexOf(w.doc);
  const name = seen.component ? w.components.get(seen.component)?.component.name || seen.component : `a ${(index.templates.get(seen.template)?.name ?? 'thing').toLowerCase()} (hidden)`;
  const at = s.where[v.id];
  return at ? `${name}, in ${placeName(w, at)}` : name;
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

/** A step's log entries in words, as a viewer may know them. */
function logLines(w: World, s: GameState, entries: Entry[], viewer: Viewer): LogLine[] {
  const lines: LogLine[] = [];
  for (const e of entries) {
    const words = entryLines(w, s, e, viewer);
    lines.push({ text: words[0], depth: e.depth, kind: e.kind });
    const changes = e.kind === 'sealed' && viewer !== 'all' && viewer !== e.seat ? 0 : e.changes.length;
    words.slice(1).forEach((text, k) => lines.push({ text, depth: e.depth + 1, kind: k < changes ? 'change' : 'skipped' }));
  }
  return lines;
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

  const pending = g.pending;
  let status: string;
  if (pending) status = `The rules ask ${seat(pending.ask.seat)}${pending.ask.prompt ? `: ${pending.ask.prompt}` : ' to choose'}`;
  else if (base.over) status = `Game over. ${base.over.text}`;
  else if (base.window) status = `${seat(base.window.responders[0] ?? null)} may respond to ${seat(base.window.seat)}’s action, or pass.`;
  else if (!who || who.role === 'anyone') status = 'The game has no stages yet: any seat may act.';
  else if (who.seat === null) status = 'No one acts now.';
  else {
    const left = tc.actionsLeft === null ? '' : ` · ${tc.actionsLeft} ${tc.actionsLeft === 1 ? 'action' : 'actions'} left`;
    const st = stageOf(w, frames[frames.length - 1]);
    status = st?.actors === 'simultaneous' ? `${seat(who.seat)} acts in ${top}${left}` : `${seat(who.seat)}’s turn in ${top}${left}`;
  }

  const log = g.steps.map((step, i) => ({ step: i, lines: logLines(w, step.state, step.entries, p.viewer) }));
  // A question during an action under way shows that action only to its seat, the seat asked and the designer, as the board does (stateFor).
  const sees = !!pending && (pending.input.kind !== 'act' || p.viewer === 'all' || p.viewer === pending.input.as || p.viewer === pending.ask.seat);
  let waiting: LogLine[] | null = null;
  if (pending && sees) {
    const hand = pendingChange(w, g);
    waiting = [...(hand ? [{ text: changeWords(w, pending.state, hand, p.viewer), depth: 0, kind: 'change' as const }] : []), ...logLines(w, pending.state, pending.entries, p.viewer)];
  }

  const offers: ActionButton[] = w.prog && !g.draft?.changes.length ? actionsFor(w, g, actingSeat(p)).map((a) => ({ name: a.name, label: a.label, self: a.self })) : [];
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
    coverWhy: p.coverWhy,
    actor: who,
    acting,
    status,
    stages,
    controls: {
      endAction: !!d?.changes.length && !pending,
      takeBack: !!d?.changes.length || !!pending,
      pass: tc.pass && !base.over && mine && !pending,
      endTurn: tc.endTurn && !!who && who.role === 'turn' && mine && !pending,
      actionsLeft: tc.actionsLeft,
    },
    over: base.over ? { text: base.over.text, winners: base.over.winners.map((n) => seat(n)) } : null,
    steppedBack: steppedBack(g),
    cursor: g.cursor,
    log,
    draft,
    waiting,
    places,
    inspect: inspectView(p, shown, offers),
    rules: !!w.prog,
    ask: pending
      ? {
          seat: pending.ask.seat,
          seatName: seat(pending.ask.seat),
          prompt: pending.ask.prompt,
          count: pending.ask.count,
          options: pending.ask.options.map((o, index) => ({ index, label: seenWords(w, shown, o, p.viewer), picked: p.picks.includes(index) })),
          canAnswer: p.viewer === 'all' || p.viewer === pending.ask.seat,
        }
      : null,
    actions: offers.filter((a) => a.self === null),
    force: g.force.map((f) => (f.face !== undefined ? `Next roll: ${f.face}` : `Next random pick: ${seenWords(w, shown, { r: 'thing', id: f.thing! }, p.viewer)}`)),
    props: w.prog
      ? {
          game: propLines(w, shown, { r: 'game' }),
          seats: Array.from({ length: g.seats }, (_, i) => ({ name: seat(i + 1), props: propLines(w, shown, { r: 'player', seat: i + 1 }) })).filter((x) => x.props.length),
        }
      : { game: [], seats: [] },
  };
}

function inspectView(p: PlaySession, s: ReturnType<typeof stateFor>, offers: ActionButton[]): InspectView | null {
  const w = p.world;
  const ins = p.inspect;
  if (!ins) return null;
  const on = (ref: Ref) => offers.filter((a) => isRef(a.self) && a.self.r === ref.r && JSON.stringify(a.self) === JSON.stringify(ref));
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
    const ref: Ref = { r: 'node', place: ins.place };
    return {
      kind: 'place',
      place: ins.place,
      actions: on(ref),
      props: propLines(w, s, ref),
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
  const ref: Ref = { r: 'thing', id: ins.id };
  return {
    kind: 'thing',
    place,
    actions: on(ref),
    props: propLines(w, s, ref),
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
