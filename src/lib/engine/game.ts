import type { BoardDoc } from '../board/model';
import type { Players } from '../things/model';
import { startComponents } from '../things/ops';
import { randomIndex, seedRng, shuffled } from './random';
import { actionsUsed, checkEnds, countAction, entry, frameSeat, markPassed, newMachine, recordPosition, seatsInPlay, stageOf, turnOver, type Out } from './time';
import { EngineError, parsePlace, placeOf, type Change, type Entry, type Game, type GameEvent, type GameState, type Place, type Thing } from './types';
import { applyChange, channelFor, countOf, makeWorld, misfit, nodeOf, outOfLimits, placeName, rebase, refusedBy, seatName, thingLabel, type World } from './world';

/**
 * Playtests (SPEC: Playtest and debug): a game set up from the design's starting setup,
 * played by hand (Stage 4 has no rules yet), with every change recorded in the history
 * log. Everything here is pure: each call takes a game and gives the next one.
 */

export { makeWorld, type World };

// ---------------------------------------------------------------------------------
// Setting up

export function emptyState(seed: string): GameState {
  return { things: {}, places: {}, where: {}, counts: {}, rng: seedRng(seed), time: [], starts: {}, ends: {}, out: [], window: null, sealed: {}, seen: {}, last: null, over: null };
}

/** Starts a playtest from the design (SPEC: run the game in the editor), for a number of seats and a seed. */
export function startGame(doc: BoardDoc, players: Players, seats: number, seed: string): { game: Game; world: World; warnings: string[] } {
  const w = makeWorld(doc, players, seats);
  const warnings: string[] = [];
  let s = emptyState(seed);
  const numbers = new Map<string, number>();
  let left = 0;
  const things: Record<string, Thing> = {};
  const places: Record<Place, string[]> = {};
  const where: Record<string, Place> = {};
  const counts: Record<Place, Record<string, number>> = {};
  for (const zone of doc.zones)
    for (const node of zone.nodes) {
      const seatList = zone.perSeat ? Array.from({ length: seats }, (_, i) => i + 1) : [null];
      for (const seat of seatList) {
        const place = placeOf(node.id, seat);
        const list: string[] = [];
        for (const t of node.things)
          for (const { component, template, copies } of startComponents(doc, t)) {
            const owner = seat ?? t.owner;
            if (owner !== null && owner > seats) {
              left += copies;
              continue;
            }
            const face = template.faces.find((f) => f.name === t.face)?.name ?? template.faces[0]?.name ?? '';
            for (let i = 0; i < copies; i++) {
              const n = (numbers.get(component.id) ?? 0) + 1;
              numbers.set(component.id, n);
              const id = `${component.id}#${n}`;
              things[id] = { id, component: component.id, template: template.id, face, owner };
              list.push(id);
              where[id] = place;
            }
          }
        places[place] = list;
        if (Object.keys(node.resources).length) counts[place] = { ...node.resources };
      }
    }
  if (left) warnings.push(`${left} ${left === 1 ? 'thing belongs' : 'things belong'} to seats that are not playing, and ${left === 1 ? 'is' : 'are'} left out.`);
  s = { ...s, things, places, where, counts };

  const out: Out = { entries: [] };
  out.entries.push(entry('setup', s, null, `The playtest starts with ${seats} ${seats === 1 ? 'seat' : 'seats'}; the seed is ${seed}.`));
  // Nodes shuffled at the start (Caleb: a node, or its type), with the seed.
  const shuffles: Change[] = [];
  for (const [nodeId, info] of w.nodes) {
    if (!(info.node.shuffle ?? info.type?.shuffle ?? false)) continue;
    for (const place of info.perSeat ? Array.from({ length: seats }, (_, i) => placeOf(nodeId, i + 1)) : [nodeId]) {
      const before = s.places[place] ?? [];
      if (before.length < 2) continue;
      const r = shuffled(s.rng, before);
      const ch: Change = { kind: 'shuffle', place, before, after: r.list };
      s = applyChange({ ...s, rng: r.rng }, ch);
      shuffles.push(ch);
    }
  }
  if (shuffles.length) out.entries.push(entry('setup', s, null, `Shuffled at the start: ${shuffles.map((c) => placeName(w, (c as { place: string }).place)).join(', ')}.`, { changes: shuffles }));
  s = runMachine(w, s, out, (m, x) => m.start(x));
  if (!s.over) s = recordPosition(w, s);
  return { game: { seats, seed, steps: [{ entries: out.entries, state: s }], cursor: 0, draft: null }, world: w, warnings };
}

/** Runs the stage machine, stopping the game if it goes round with no one acting. */
function runMachine(w: World, s: GameState, out: Out, f: (m: ReturnType<typeof newMachine>, s: GameState) => GameState): GameState {
  const m = newMachine(w, out);
  try {
    return f(m, s);
  } catch (e) {
    if (!(e instanceof EngineError)) throw e;
    const over = { ...s, over: { winners: [], text: e.message, by: null } };
    out.entries.push(entry('end', over, null, e.message));
    return over;
  }
}

// ---------------------------------------------------------------------------------
// Who acts

export type Role = 'turn' | 'response' | 'anyone';

/** Who may act now: the seat whose turn it is, the seat responding in a window, or anyone when the game has no stages. */
export function actorOf(w: World, s: GameState): { seat: number | null; role: Role } | null {
  if (s.over) return null;
  if (s.window) return { seat: s.window.responders[0] ?? null, role: 'response' };
  const f = s.time[s.time.length - 1];
  if (!f || !f.stage) return { seat: null, role: 'anyone' };
  return { seat: frameSeat(w, f), role: 'turn' };
}

/** The state the game is at: the action being made, or the step the log is at. */
export function liveState(game: Game): GameState {
  return game.draft ? game.draft.states[game.draft.states.length - 1] : game.steps[game.cursor].state;
}

export const steppedBack = (game: Game) => game.cursor < game.steps.length - 1;

/** What the current stage lets the acting seat do besides changes. */
export function turnControls(w: World, game: Game, free: boolean): { endTurn: boolean; pass: boolean; actionsLeft: number | null; stage: string | null } {
  const s = game.steps[game.cursor].state;
  const f = s.time[s.time.length - 1];
  const st = stageOf(w, f);
  if (s.over) return { endTurn: false, pass: false, actionsLeft: null, stage: null };
  if (s.window) return { endTurn: false, pass: true, actionsLeft: null, stage: st?.name ?? null };
  if (!st) return { endTurn: false, pass: false, actionsLeft: null, stage: null };
  const e = st.end;
  const actionsLeft = (e.by === 'actions' || e.by === 'passed') && e.count !== null ? Math.max(0, e.count - f.actions) : null;
  return { endTurn: free || e.by === 'choice' || e.by === 'passed', pass: e.by === 'passed', actionsLeft, stage: st.name };
}

// ---------------------------------------------------------------------------------
// Changes by hand

export type Request =
  | { kind: 'move'; thing: string; to: Place; at?: number }
  | { kind: 'draw'; from: Place; to: Place; at?: number; forced?: string }
  | { kind: 'flip'; thing: string; face?: string }
  | { kind: 'roll'; thing: string; forced?: string }
  | { kind: 'shuffle'; place: Place }
  | { kind: 'count'; place: Place; resource: string; delta: number }
  | { kind: 'transfer'; resource: string; from: Place; to: Place; amount?: number };

function err(why: string): never {
  throw new EngineError(why);
}

/** Where an action by a seat starts from: in a secret stage, with that seat's own hidden actions in effect. */
function baseFor(w: World, game: Game, seat: number): GameState {
  const s = game.steps[game.cursor].state;
  let mine = s;
  for (const action of s.sealed[seat] ?? []) for (const ch of action) if (!misfit(w, mine, ch)) mine = applyChange(mine, rebase(mine, ch));
  return mine;
}

function moveChange(w: World, s: GameState, thing: string, to: Place, at: number | undefined, how: 'hand' | 'top' | 'random' | 'forced', free: boolean): Change {
  const t = s.things[thing] ?? err(`${thing} is not in play.`);
  const from = s.where[thing];
  const toInfo = nodeOf(w, to) ?? err(`${to} is not a node.`);
  const list = (s.places[to] ?? []).filter((id) => id !== thing);
  const where = at ?? (toInfo.holds === 'stack' ? 0 : list.length);
  if (from !== to && !free) {
    const path = channelFor(w, from, to, t);
    if ('why' in path) err(path.why);
    const why = refusedBy(w, to, t);
    if (why) err(why);
  }
  const seat = parsePlace(to).seat;
  const owner: [number | null, number | null] | undefined = seat !== null && seat !== t.owner ? [t.owner, seat] : undefined;
  return { kind: 'move', thing, from, to, at: where, how, ...(owner ? { owner } : {}), ...(free && from !== to ? { free: true } : {}) };
}

/** Turns a request into a change on the given state, by the design's rules unless `free` (Caleb: a free-move switch). */
export function changeFor(w: World, s: GameState, req: Request, free: boolean): { change: Change; rng: GameState['rng'] } {
  let rng = s.rng;
  switch (req.kind) {
    case 'move': {
      const from = s.where[req.thing] ?? err(`${req.thing} is not in play.`);
      const info = nodeOf(w, from);
      const list = s.places[from] ?? [];
      if (from !== req.to && !free) {
        if (info?.holds === 'bag') err('Things come out of a bag at random: drag the bag itself.');
        if (info?.holds === 'stack' && list[0] !== req.thing) err('Only the top of a stack can be taken.');
      }
      const how = info?.holds === 'stack' && list[0] === req.thing ? 'top' : 'hand';
      return { change: moveChange(w, s, req.thing, req.to, req.at, how, free), rng };
    }
    case 'draw': {
      const list = s.places[req.from] ?? [];
      if (list.length === 0) err(`${placeName(w, req.from)} is empty.`);
      let thing: string;
      let how: 'top' | 'random' | 'forced';
      if (req.forced) {
        if (!list.includes(req.forced)) err(`${req.forced} is not in ${placeName(w, req.from)}.`);
        thing = req.forced;
        how = 'forced';
      } else if (nodeOf(w, req.from)?.holds === 'bag') {
        const r = randomIndex(rng, list.length);
        rng = r.rng;
        thing = list[r.index];
        how = 'random';
      } else {
        thing = list[0];
        how = 'top';
      }
      return { change: moveChange(w, s, thing, req.to, req.at, how, free), rng };
    }
    case 'flip':
    case 'roll': {
      const t = s.things[req.thing] ?? err(`${req.thing} is not in play.`);
      const faces = w.components.get(t.component)?.template.faces.map((f) => f.name) ?? [];
      if (faces.length < 2) err(`${thingLabel(w, t)} has only one face.`);
      if (req.kind === 'flip') {
        const to = req.face ?? faces[(faces.indexOf(t.face) + 1) % faces.length];
        if (!faces.includes(to)) err(`${thingLabel(w, t)} has no face called ${to}.`);
        if (to === t.face) err(`${thingLabel(w, t)} is already on its ${to} face.`);
        return { change: { kind: 'face', thing: t.id, from: t.face, to, how: 'flip' }, rng };
      }
      if (req.forced) {
        if (!faces.includes(req.forced)) err(`${thingLabel(w, t)} has no face called ${req.forced}.`);
        return { change: { kind: 'face', thing: t.id, from: t.face, to: req.forced, how: 'forced' }, rng };
      }
      const r = randomIndex(rng, faces.length);
      return { change: { kind: 'face', thing: t.id, from: t.face, to: faces[r.index], how: 'roll' }, rng: r.rng };
    }
    case 'shuffle': {
      const before = s.places[req.place] ?? [];
      if (before.length < 2) err(`${placeName(w, req.place)} has nothing to shuffle.`);
      const r = shuffled(rng, before);
      return { change: { kind: 'shuffle', place: req.place, before, after: r.list }, rng: r.rng };
    }
    case 'count': {
      const from = countOf(s, req.place, req.resource);
      const to = from + req.delta;
      if (!free) {
        const why = outOfLimits(w, req.place, req.resource, to);
        if (why) err(why);
      }
      return { change: { kind: 'count', place: req.place, resource: req.resource, from, to, ...(free ? { free: true } : {}) }, rng };
    }
    case 'transfer': {
      const amount = req.amount ?? 1;
      if (req.from === req.to) err('That is the same node.');
      if (!free) {
        const path = channelFor(w, req.from, req.to, null);
        if ('why' in path) err(path.why);
        const why = outOfLimits(w, req.from, req.resource, countOf(s, req.from, req.resource) - amount) ?? outOfLimits(w, req.to, req.resource, countOf(s, req.to, req.resource) + amount);
        if (why) err(why);
      }
      return { change: { kind: 'transfer', resource: req.resource, from: req.from, to: req.to, amount, ...(free ? { free: true } : {}) }, rng };
    }
  }
}

/**
 * Makes a change as part of the action being made. `as` is the seat the person at the
 * device is acting as; it must be the seat whose turn it is (or that is responding),
 * except in a game with no stages, where any seat may act.
 */
export function act(w: World, game: Game, req: Request, as: number, free: boolean): Game {
  const base = game.steps[game.cursor].state;
  const who = actorOf(w, base) ?? err('The game is over. Step back through the log, or start again.');
  if (who.role !== 'anyone' && who.seat !== as) err(who.seat === null ? 'No one acts now.' : `It is ${seatName(w, who.seat)}’s ${who.role === 'response' ? 'response' : 'turn'}.`);
  if (who.role === 'anyone' && (as < 1 || as > w.seats)) err('Choose a seat to act as.');
  if (game.draft && game.draft.seat !== as) err(`${seatName(w, game.draft.seat)} has an action under way: end it or take it back first.`);
  const draft = game.draft ?? { seat: as, changes: [], states: [baseFor(w, game, as)] };
  const s = draft.states[draft.states.length - 1];
  const { change, rng } = changeFor(w, s, req, free);
  const next = applyChange({ ...s, rng }, change);
  return { ...game, draft: { ...draft, changes: [...draft.changes, change], states: [...draft.states, next] } };
}

/** Takes back the last change of the action being made. */
export function undoChange(game: Game): Game {
  const d = game.draft;
  if (!d) return game;
  if (d.changes.length <= 1) return { ...game, draft: null };
  return { ...game, draft: { ...d, changes: d.changes.slice(0, -1), states: d.states.slice(0, -1) } };
}

function eventsFor(changes: readonly Change[], seat: number | null): GameEvent[] {
  const one = (ch: Change, when: 'before' | 'after'): GameEvent => {
    if (ch.kind === 'move') return { when, name: 'move', seat, thing: ch.thing, from: ch.from, to: ch.to };
    if (ch.kind === 'face') return { when, name: 'face', seat, thing: ch.thing };
    if (ch.kind === 'shuffle') return { when, name: 'shuffle', seat, to: ch.place };
    if (ch.kind === 'count') return { when, name: 'count', seat, to: ch.place };
    return { when, name: 'transfer', seat, from: ch.from, to: ch.to };
  };
  return [{ when: 'before', name: 'action', seat }, ...changes.map((c) => one(c, 'before')), ...changes.map((c) => one(c, 'after')), { when: 'after', name: 'action', seat }];
}

function commit(game: Game, entries: Entry[], state: GameState): Game {
  const steps = [...game.steps.slice(0, game.cursor + 1), { entries, state }];
  return { ...game, steps, cursor: steps.length - 1, draft: null };
}

type M = ReturnType<typeof newMachine>;

/** After an action has taken effect: it counts for the turn, the game may end, and the turn may be over. */
function finishAction(w: World, s: GameState, m: M, seat: number): GameState {
  const f = s.time[s.time.length - 1];
  const turnSeat = f && f.stage ? frameSeat(w, f) : null;
  if (turnSeat === seat) s = countAction(s);
  s = { ...s, last: seat };
  s = checkEnds(w, s, m, { action: true, only: 'rest' });
  if (s.over) return s;
  if (turnSeat === seat) {
    if (actionsUsed(w, s)) s = m.endTurn(s);
    else {
      const why = turnOver(w, s, seat);
      if (why) {
        m.log(s, 'note', seat, why);
        s = m.endTurn(s);
      }
    }
  }
  if (s.over) return s;
  s = recordPosition(w, s);
  return checkEnds(w, s, m, { action: true, only: 'repeat' });
}

/** The pending action takes effect after every seat has responded; changes that no longer fit are skipped. */
function resolveWindow(w: World, s: GameState, m: M): GameState {
  const win = s.window!;
  const applied: Change[] = [];
  const skipped: Change[] = [];
  s = { ...s, window: null };
  for (const raw of win.changes) {
    const ch = rebase(s, raw);
    const why = misfit(w, s, ch);
    if (why) skipped.push(raw);
    else {
      s = applyChange(s, ch);
      applied.push(ch);
    }
  }
  m.log(s, 'resolve', win.seat, skipped.length ? `${seatName(w, win.seat)}’s action resolves; ${skipped.length} of its changes no longer fit and ${skipped.length === 1 ? 'is' : 'are'} skipped.` : `${seatName(w, win.seat)}’s action resolves.`, {
    changes: applied,
    skipped,
    events: eventsFor(applied, win.seat),
  });
  return finishAction(w, s, m, win.seat);
}

/** Ends the action being made (Caleb: the player ends each action). */
export function endAction(w: World, game: Game): Game {
  const d = game.draft;
  if (!d || d.changes.length === 0) err('Nothing to end: make a change first.');
  const base = game.steps[game.cursor].state;
  const after = d.states[d.states.length - 1];
  const out: Out = { entries: [] };
  const f = base.time[base.time.length - 1];
  const st = stageOf(w, f);
  const s = runMachine(w, base, out, (m) => {
    if (base.window) {
      let s: GameState = { ...after, window: { ...base.window, responders: base.window.responders.slice(1) } };
      m.log(s, 'response', d.seat, `${seatName(w, d.seat)} responds.`, { changes: d.changes, events: eventsFor(d.changes, d.seat) });
      s = checkEnds(w, { ...s, last: d.seat }, m, { action: true, only: 'rest' });
      if (!s.over && s.window!.responders.length === 0) s = resolveWindow(w, s, m);
      return s;
    }
    if (st && st.actors === 'simultaneous' && st.secret && st.stages.length === 0) {
      let s: GameState = { ...base, rng: after.rng, sealed: { ...base.sealed, [d.seat]: [...(base.sealed[d.seat] ?? []), d.changes] }, last: d.seat };
      m.log(s, 'sealed', d.seat, `${seatName(w, d.seat)} acts in secret.`, { changes: d.changes });
      s = countAction(s);
      if (actionsUsed(w, s)) return m.endTurn(s);
      const why = turnOver(w, s, d.seat);
      if (why) {
        m.log(s, 'note', d.seat, why);
        return m.endTurn(s);
      }
      return s;
    }
    const others = seatsInPlay(w, base).filter((n) => n !== d.seat);
    if (st && st.responses && others.length) {
      const order = [...others.filter((n) => n > d.seat), ...others.filter((n) => n < d.seat)];
      const s: GameState = { ...base, rng: after.rng, window: { seat: d.seat, changes: d.changes, responders: order } };
      m.log(s, 'window', d.seat, `${seatName(w, d.seat)}’s action waits for responses from ${order.map((n) => seatName(w, n)).join(', then ')}.`, { changes: d.changes, events: eventsFor(d.changes, d.seat).filter((e) => e.when === 'before') });
      return s;
    }
    const s = after;
    m.log(s, 'action', d.seat, `${seatName(w, d.seat)} acts.`, { changes: d.changes, events: eventsFor(d.changes, d.seat) });
    return finishAction(w, s, m, d.seat);
  });
  return commit(game, out.entries, s);
}

/** Passes: out of a stage that ends when every seat has passed, or no response in a window. */
export function pass(w: World, game: Game, as: number): Game {
  if (game.draft?.changes.length) err('End or take back the action under way first.');
  const base = game.steps[game.cursor].state;
  const who = actorOf(w, base);
  if (!who || who.seat !== as) err('It is not your turn to pass.');
  const out: Out = { entries: [] };
  const s = runMachine(w, base, out, (m) => {
    if (base.window) {
      let s: GameState = { ...base, window: { ...base.window, responders: base.window.responders.slice(1) } };
      m.log(s, 'pass', as, `${seatName(w, as)} does not respond.`);
      if (s.window!.responders.length === 0) s = resolveWindow(w, s, m);
      return s;
    }
    const st = stageOf(w, base.time[base.time.length - 1]);
    if (!st || st.end.by !== 'passed') err('Passing is for a stage that ends when every seat has passed.');
    const s = markPassed(base, as);
    m.log(s, 'pass', as, `${seatName(w, as)} passes.`);
    return m.endTurn(s);
  });
  return commit(game, out.entries, s);
}

/** Ends the acting seat's turn: when the stage lets the player choose, or always with free move. */
export function endTurn(w: World, game: Game, as: number, free: boolean): Game {
  let g = game;
  if (g.draft?.changes.length) {
    const before = g.steps[g.cursor].state;
    g = endAction(w, g);
    const now = g.steps[g.cursor].state;
    // Ending the action may already have ended the turn, or opened a window.
    if (now.over || now.window || frameSeat(w, now.time[now.time.length - 1]) !== frameSeat(w, before.time[before.time.length - 1]) || now.time.length !== before.time.length) return g;
  }
  const base = g.steps[g.cursor].state;
  const who = actorOf(w, base);
  if (!who || who.role === 'response') err('There is no turn to end now.');
  if (who.role === 'anyone') err('The game has no stages, so there are no turns to end.');
  if (who.seat !== as) err(`It is ${seatName(w, who.seat)}’s turn.`);
  if (!turnControls(w, g, free).endTurn) err('This stage ends turns by itself. Turn on free move to end it anyway.');
  const out: Out = { entries: [] };
  const s = runMachine(w, base, out, (m) => {
    m.log(base, 'end_turn', as, `${seatName(w, as)} ends the turn.`);
    return m.endTurn(base);
  });
  return commit(g, out.entries, s);
}

/** Moves through the log (SPEC: step backward and forward through the history log). */
export function stepTo(game: Game, cursor: number): Game {
  return { ...game, cursor: Math.max(0, Math.min(game.steps.length - 1, cursor)), draft: null };
}

/** Drops the steps after the one the log is at, before playing on from there. */
export function dropLater(game: Game): Game {
  return { ...game, steps: game.steps.slice(0, game.cursor + 1) };
}
