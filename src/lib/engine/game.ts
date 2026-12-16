import type { BoardDoc } from '../board/model';
import type { Decl } from '../lang/ast';
import { compile, type SourceFile } from '../lang/program';
import type { Players } from '../things/model';
import { startComponents } from '../things/ops';
import { randomIndex, seedRng, shuffled } from './random';
import { AFTER, ALL, BEFORE, CHECK, Paused, REST, RuleError, Run, same, valueWords } from './rules';
import { actionsUsed, checkEnds, countAction, entry, frameSeat, markPassed, newMachine, recordPosition, Runaway, seatsInPlay, stageOf, turnKey, turnOver, type Machine, type Out } from './time';
import { EngineError, parsePlace, placeOf, type Change, type Entry, type Force, type Game, type GameEvent, type GameState, type Input, type Place, type Ref, type Thing, type Value } from './types';
import { applyChange, channelFor, countOf, makeWorld, misfit, nodeOf, outOfLimits, placeName, rebase, refusedBy, seatName, thingLabel, type World } from './world';

/**
 * Playtests (SPEC: Playtest and debug): a game set up from the design's starting setup,
 * played by hand and by its rules (Stage 5, `rules.ts`), with every change recorded in the
 * history log. Everything here is pure: each call takes a game and gives the next one.
 *
 * Every call is an input. When the rules ask a player something, the input stops and the
 * game keeps it as `pending`, unchanged otherwise; the answer does the input again from the
 * same game with the answers so far (`answer`).
 */

export { makeWorld, type World };

// ---------------------------------------------------------------------------------
// Setting up

export function emptyState(seed: string): GameState {
  return { things: {}, places: {}, where: {}, counts: {}, rng: seedRng(seed), time: [], starts: {}, ends: {}, out: [], window: null, sealed: {}, seen: {}, last: null, over: null, props: {} };
}

/** What an input is done with: the answers given so far to the rules' questions. */
export interface Opts {
  answers?: number[][];
}

const ANSWER_FIRST = 'The rules are waiting for an answer: answer it, or take it back.';

/** The rules' run for one input, by its log: so the input's forced picks can be counted off when it is done. */
const runs = new WeakMap<Out, Run>();

function newRun(w: World, out: Out, opts: Opts, force: readonly Force[]): Run | null {
  if (!w.prog) return null;
  const rt = new Run(w, w.prog, out, opts.answers ?? [], force);
  runs.set(out, rt);
  return rt;
}

/** Does an input; when the rules ask something it stops, and the game keeps it waiting for the answer. A rule's error refuses the input. */
function guard(game: Game, input: Input, opts: Opts, f: (out: Out) => Game): Game {
  const out: Out = { entries: [] };
  try {
    const next = f(out);
    const used = runs.get(out)?.forcesUsed ?? 0;
    return used ? { ...next, force: next.force.slice(used) } : next;
  } catch (e) {
    if (e instanceof Paused) return { ...game, pending: { input, answers: opts.answers ?? [], ask: e.ask, state: e.state, entries: out.entries.slice() } };
    if (e instanceof RuleError) throw new EngineError(e.message);
    throw e;
  }
}

/** Starts a playtest from the design (SPEC: run the game in the editor), for a number of seats and a seed. */
export function startGame(doc: BoardDoc, players: Players, seats: number, seed: string, opts: Opts = {}): { game: Game; world: World; warnings: string[] } {
  const warnings: string[] = [];
  let prog = null;
  if (doc.rules.length) {
    const p = compile(doc, doc.rules);
    if (p.errors) warnings.push(`The rules have ${p.errors} ${p.errors === 1 ? 'error' : 'errors'}, so this playtest runs without them. The Rules tab shows where.`);
    else prog = p;
  }
  const w = makeWorld(doc, players, seats, prog);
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

  const entries: Entry[] = [entry('setup', s, null, `The playtest starts with ${seats} ${seats === 1 ? 'seat' : 'seats'}; the seed is ${seed}.`)];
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
  if (shuffles.length) entries.push(entry('setup', s, null, `Shuffled at the start: ${shuffles.map((c) => placeName(w, (c as { place: string }).place)).join(', ')}.`, { changes: shuffles }));
  const setup: Game = { seats, seed, steps: [{ entries, state: s }], cursor: 0, draft: null, pending: null, force: [] };
  return { game: begin(w, setup, opts), world: w, warnings };
}

/** The game begins: the rules for its start run and the stages start. What happens goes into step 0, after the setup. */
export function begin(w: World, game: Game, opts: Opts = {}): Game {
  return guard(game, { kind: 'begin' }, opts, (out) => {
    const setup = game.steps[0];
    const rt = newRun(w, out, opts, game.force);
    let s = runMachine(w, setup.state, out, rt, (m) => m.start(setup.state));
    if (!s.over) s = recordPosition(w, s);
    return { ...game, steps: [{ entries: [...setup.entries, ...out.entries], state: s }], cursor: 0 };
  });
}

/** Runs the stage machine, stopping the game if it goes round with no one acting. When the game ends, its end rules run. */
function runMachine(w: World, s: GameState, out: Out, rt: Run | null, f: (m: Machine) => GameState): GameState {
  const m = newMachine(w, out, rt);
  let next: GameState;
  try {
    next = f(m);
  } catch (e) {
    if (!(e instanceof Runaway)) throw e;
    const over = { ...s, over: { winners: [], text: e.message, by: null } };
    out.entries.push(entry('end', over, null, e.message));
    return over;
  }
  if (rt && next.over && !s.over) next = rt.moment(next, m, 'end', { r: 'game' }, null).s;
  return next;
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

/** The state the game is at: a question waiting, the action being made, or the step the log is at. */
export function liveState(game: Game): GameState {
  if (game.pending) return game.pending.state;
  return game.draft ? game.draft.states[game.draft.states.length - 1] : game.steps[game.cursor].state;
}

export const steppedBack = (game: Game) => game.cursor < game.steps.length - 1;

/** What the current stage lets the acting seat do besides changes. */
export function turnControls(w: World, game: Game, free: boolean): { endTurn: boolean; pass: boolean; actionsLeft: number | null; stage: string | null } {
  const s = game.steps[game.cursor].state;
  const f = s.time[s.time.length - 1];
  const st = stageOf(w, f);
  if (s.over || game.pending) return { endTurn: false, pass: false, actionsLeft: null, stage: null };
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
  let channel: string | undefined;
  if (from !== to && !free) {
    const path = channelFor(w, from, to, t);
    if ('why' in path) err(path.why);
    channel = path.channel.id;
    const why = refusedBy(w, to, t);
    if (why) err(why);
  }
  const seat = parsePlace(to).seat;
  const owner: [number | null, number | null] | undefined = seat !== null && seat !== t.owner ? [t.owner, seat] : undefined;
  return { kind: 'move', thing, from, to, at: where, how, ...(owner ? { owner } : {}), ...(free && from !== to ? { free: true } : {}), ...(channel ? { channel } : {}) };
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

/** Whether the rules for a seat's hand changes wait until the action takes effect: in a stage with response windows, or a secret one. */
function rulesWait(w: World, base: GameState, seat: number): boolean {
  if (base.window) return false;
  const st = stageOf(w, base.time[base.time.length - 1]);
  if (!st) return false;
  if (st.actors === 'simultaneous' && st.secret && st.stages.length === 0) return true;
  return st.responses && seatsInPlay(w, base).some((n) => n !== seat);
}

function checkActor(w: World, game: Game, as: number) {
  if (game.pending) err(ANSWER_FIRST);
  const base = game.steps[game.cursor].state;
  const who = actorOf(w, base) ?? err('The game is over. Step back through the log, or start again.');
  if (who.role !== 'anyone' && who.seat !== as) err(who.seat === null ? 'No one acts now.' : `It is ${seatName(w, who.seat)}’s ${who.role === 'response' ? 'response' : 'turn'}.`);
  if (who.role === 'anyone' && (as < 1 || as > w.seats)) err('Choose a seat to act as.');
}

/**
 * Makes a change as part of the action being made. `as` is the seat the person at the
 * device is acting as; it must be the seat whose turn it is (or that is responding),
 * except in a game with no stages, where any seat may act. The rules answer it at once:
 * its before rules may refuse it, and its on and after rules run (in a stage with response
 * windows or a secret one, when the action takes effect).
 */
export function act(w: World, game: Game, req: Request, as: number, free: boolean, opts: Opts = {}): Game {
  checkActor(w, game, as);
  if (game.draft && game.draft.seat !== as) err(`${seatName(w, game.draft.seat)} has an action under way: end it or take it back first.`);
  const base = game.steps[game.cursor].state;
  return guard(game, { kind: 'act', req, as, free }, opts, (out) => {
    const draft = game.draft ?? { seat: as, changes: [], states: [baseFor(w, game, as)], items: [] };
    const s = draft.states[draft.states.length - 1];
    const { change, rng } = changeFor(w, s, req, free);
    const rt = newRun(w, out, opts, game.force);
    if (!rt) {
      const next = applyChange({ ...s, rng }, change);
      return { ...game, draft: { ...draft, changes: [...draft.changes, change], states: [...draft.states, next], items: [...draft.items, { size: 1, entries: [], controls: [], force: game.force }] } };
    }
    rt.s = { ...s, rng };
    const refused = rt.hand(change, as, rulesWait(w, base, as) ? BEFORE : ALL);
    if (refused !== null) err(`Refused by the rules: ${refused}`);
    const item = { size: rt.applied.length, entries: out.entries, controls: rt.controls, force: game.force };
    return {
      ...game,
      draft: { ...draft, changes: [...draft.changes, ...rt.applied.map((a) => a.change)], states: [...draft.states, ...rt.applied.map((a) => a.state)], items: [...draft.items, item] },
    };
  });
}

/** Takes back the last change of the action being made, with what the rules did because of it; or the question waiting. */
export function undoChange(game: Game): Game {
  if (game.pending) return { ...game, pending: null };
  const d = game.draft;
  if (!d) return game;
  const last = d.items[d.items.length - 1];
  const n = last?.size ?? 1;
  const force = last?.force ?? game.force;
  if (d.items.length <= 1) return { ...game, draft: null, force };
  return { ...game, force, draft: { ...d, changes: d.changes.slice(0, -n), states: d.states.slice(0, -n), items: d.items.slice(0, -1) } };
}

function eventsFor(changes: readonly Change[], seat: number | null): GameEvent[] {
  const one = (ch: Change, when: 'before' | 'after'): GameEvent[] => {
    if (ch.kind === 'move') return [{ when, name: 'move', seat, thing: ch.thing, from: ch.from, to: ch.to }];
    if (ch.kind === 'face') return [{ when, name: 'face', seat, thing: ch.thing }];
    if (ch.kind === 'shuffle') return [{ when, name: 'shuffle', seat, to: ch.place }];
    if (ch.kind === 'count') return [{ when, name: 'count', seat, to: ch.place }];
    if (ch.kind === 'transfer') return [{ when, name: 'transfer', seat, from: ch.from, to: ch.to }];
    return [];
  };
  return [{ when: 'before', name: 'action', seat }, ...changes.flatMap((c) => one(c, 'before')), ...changes.flatMap((c) => one(c, 'after')), { when: 'after', name: 'action', seat }];
}

function commit(game: Game, entries: Entry[], state: GameState): Game {
  const steps = [...game.steps.slice(0, game.cursor + 1), { entries, state }];
  return { ...game, steps, cursor: steps.length - 1, draft: null, pending: null };
}

/** After an action has taken effect: it counts for the turn, the game may end, what the rules asked for happens, and the turn may be over. */
function finishAction(w: World, s: GameState, m: Machine, seat: number, rt: Run | null): GameState {
  const f = s.time[s.time.length - 1];
  const turnSeat = f && f.stage ? frameSeat(w, f) : null;
  if (turnSeat === seat) s = countAction(s);
  s = { ...s, last: seat };
  s = checkEnds(w, s, m, { action: true, only: 'rest' });
  if (s.over) return s;
  if (rt?.busy()) {
    const key = turnKey(w, s);
    s = rt.settle(s, m);
    if (s.over) return s;
    if (turnKey(w, s) !== key) return checkEnds(w, recordPosition(w, s), m, { action: true, only: 'repeat' });
  }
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

/** The pending action takes effect after every seat has responded; changes that no longer fit are skipped. Then its rules run. */
function resolveWindow(w: World, s: GameState, m: Machine, rt: Run | null): GameState {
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
  if (rt) {
    s = rt.resolved(s, m, applied, win.seat);
    if (win.action) {
      const a = findAction(w, win.action.name, win.action.self);
      if (a) {
        rt.s = s;
        rt.action(a.file, a.decl, win.action.self, win.seat, REST, actionNote(w, win.seat, a.decl.name, win.action.self));
        s = rt.s;
      }
    }
  }
  return finishAction(w, s, m, win.seat, rt);
}

/** Ends the action being made (Caleb: the player ends each action). */
export function endAction(w: World, game: Game, opts: Opts = {}): Game {
  if (game.pending) err(ANSWER_FIRST);
  const d = game.draft;
  if (!d || d.changes.length === 0) err('Nothing to end: make a change first.');
  return guard(game, { kind: 'end-action' }, opts, (out) => {
    const base = game.steps[game.cursor].state;
    const after = d.states[d.states.length - 1];
    const f = base.time[base.time.length - 1];
    const st = stageOf(w, f);
    const hand = d.changes.filter((c) => !c.rule);
    const ruleEntries = d.items.flatMap((i) => i.entries);
    const rt = newRun(w, out, opts, game.force);
    const s = runMachine(w, base, out, rt, (m) => {
      rt?.controls.push(...d.items.flatMap((i) => i.controls));
      if (base.window) {
        let s: GameState = { ...after, window: { ...base.window, responders: base.window.responders.slice(1) } };
        m.log(s, 'response', d.seat, `${seatName(w, d.seat)} responds.`, { changes: hand, events: eventsFor(hand, d.seat) });
        out.entries.push(...ruleEntries);
        s = checkEnds(w, { ...s, last: d.seat }, m, { action: true, only: 'rest' });
        if (!s.over && rt?.busy()) s = rt.settle(s, m);
        if (!s.over && s.window && s.window.responders.length === 0) s = resolveWindow(w, s, m, rt);
        return s;
      }
      if (st && st.actors === 'simultaneous' && st.secret && st.stages.length === 0) {
        let s: GameState = { ...base, rng: after.rng, sealed: { ...base.sealed, [d.seat]: [...(base.sealed[d.seat] ?? []), d.changes] }, last: d.seat };
        m.log(s, 'sealed', d.seat, `${seatName(w, d.seat)} acts in secret.`, { changes: d.changes });
        s = countAction(s);
        if (rt?.busy()) {
          const key = turnKey(w, s);
          s = rt.settle(s, m);
          if (s.over || turnKey(w, s) !== key) return s;
        }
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
        let s: GameState = { ...base, rng: after.rng, window: { seat: d.seat, changes: d.changes, responders: order } };
        m.log(s, 'window', d.seat, `${seatName(w, d.seat)}’s action waits for responses from ${order.map((n) => seatName(w, n)).join(', then ')}.`, { changes: hand, events: eventsFor(hand, d.seat).filter((e) => e.when === 'before') });
        out.entries.push(...ruleEntries);
        if (rt?.busy()) s = rt.settle(s, m);
        return s;
      }
      m.log(after, 'action', d.seat, `${seatName(w, d.seat)} acts.`, { changes: hand, events: eventsFor(hand, d.seat) });
      out.entries.push(...ruleEntries);
      return finishAction(w, after, m, d.seat, rt);
    });
    return commit(game, out.entries, s);
  });
}

/** Passes: out of a stage that ends when every seat has passed, or no response in a window. The rules may refuse it. */
export function pass(w: World, game: Game, as: number, opts: Opts = {}): Game {
  if (game.pending) err(ANSWER_FIRST);
  if (game.draft?.changes.length) err('End or take back the action under way first.');
  const base = game.steps[game.cursor].state;
  const who = actorOf(w, base);
  if (!who || who.seat !== as) err('It is not your turn to pass.');
  if (!base.window) {
    const st = stageOf(w, base.time[base.time.length - 1]);
    if (!st || st.end.by !== 'passed') err('Passing is for a stage that ends when every seat has passed.');
  }
  return guard(game, { kind: 'pass', as }, opts, (out) => {
    const rt = newRun(w, out, opts, game.force);
    const s = runMachine(w, base, out, rt, (m) => {
      let s = base;
      const ev = [{ name: 'pass', details: [{ r: 'player', seat: as } as Value] }];
      if (rt) {
        rt.s = s;
        rt.actor = as;
        const refused = rt.fire(ev, null, true, CHECK);
        if (refused !== null) err(`Refused by the rules: ${refused}`);
        s = rt.s;
      }
      const afterRules = (x: GameState) => {
        if (!rt) return x;
        rt.s = x;
        rt.actor = as;
        rt.fire(ev, null, true, AFTER);
        return rt.s;
      };
      if (s.window) {
        s = { ...s, window: { ...s.window, responders: s.window.responders.slice(1) } };
        m.log(s, 'pass', as, `${seatName(w, as)} does not respond.`);
        s = afterRules(s);
        if (!s.over && rt?.busy()) s = rt.settle(s, m);
        if (!s.over && s.window && s.window.responders.length === 0) s = resolveWindow(w, s, m, rt);
        return s;
      }
      s = markPassed(s, as);
      m.log(s, 'pass', as, `${seatName(w, as)} passes.`);
      s = afterRules(s);
      if (rt?.busy()) {
        const key = turnKey(w, s);
        s = rt.settle(s, m);
        if (s.over || turnKey(w, s) !== key) return s;
      }
      return m.endTurn(s);
    });
    return commit(game, out.entries, s);
  });
}

/** Ends the acting seat's turn: when the stage lets the player choose, or always with free move. A rule may refuse it. */
export function endTurn(w: World, game: Game, as: number, free: boolean, opts: Opts = {}): Game {
  if (game.pending) err(ANSWER_FIRST);
  let g = game;
  if (g.draft?.changes.length) {
    const before = g.steps[g.cursor].state;
    g = endAction(w, g, opts);
    if (g.pending) return g;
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
  return guard(g, { kind: 'end-turn', as, free }, opts, (out) => {
    const rt = newRun(w, out, opts, g.force);
    const key = turnKey(w, base);
    const s = runMachine(w, base, out, rt, (m) => {
      m.log(base, 'end_turn', as, `${seatName(w, as)} ends the turn.`);
      return m.endTurn(base);
    });
    if (!s.over && turnKey(w, s) === key) {
      const refused = [...out.entries].reverse().find((e) => e.kind === 'refused');
      if (refused) err(refused.note);
    }
    return commit(g, out.entries, s);
  });
}

// ---------------------------------------------------------------------------------
// Named actions (Caleb: by hand, plus named actions)

export interface ActionOffer {
  name: string;
  /** The action's name as a button says it: “Buy card”. */
  label: string;
  /** What it is written on (a thing, a node, a stage), or nothing for the game's own. */
  self: Value;
  /** Where it is declared. */
  file: string;
}

export const actionLabel = (name: string) => {
  const words = name.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function actionNote(w: World, seat: number, name: string, self: Value): string {
  return `${seatName(w, seat)}: ${actionLabel(name)}${self === null ? '' : ` (${valueWords(w, self)})`}.`;
}

function findAction(w: World, name: string, self: Value): { file: SourceFile; decl: Decl & { k: 'action' } } | null {
  const prog = w.prog;
  if (!prog) return null;
  return prog.actions.find((a) => a.decl.name === name && (self === null ? !a.file.owner : !!a.file.owner && new Run(w, prog, { entries: [] }).actionSelves(a.file).length >= 0)) ?? null;
}

/** Whether a seat may take named actions now, or why not. */
function actionBlock(w: World, game: Game, seat: number | null): string | null {
  if (!w.prog) return 'The game has no rules.';
  if (game.pending) return ANSWER_FIRST;
  if (game.draft?.changes.length) return 'End or take back the action under way first.';
  if (seat === null) return 'No one acts now.';
  const base = game.steps[game.cursor].state;
  const who = actorOf(w, base);
  if (!who) return 'The game is over.';
  if (who.role !== 'anyone' && who.seat !== seat) return who.seat === null ? 'No one acts now.' : `It is ${seatName(w, who.seat)}’s ${who.role === 'response' ? 'response' : 'turn'}.`;
  const st = stageOf(w, base.time[base.time.length - 1]);
  if (st && st.actors === 'simultaneous' && st.secret && st.stages.length === 0) return 'Named actions cannot be taken in a secret stage.';
  return null;
}

/** The named actions a seat may take now (their `if` holds), on the game and on everything they are written on. */
export function actionsFor(w: World, game: Game, seat: number | null): ActionOffer[] {
  if (actionBlock(w, game, seat) !== null) return [];
  const prog = w.prog!;
  const base = game.steps[game.cursor].state;
  const rt = new Run(w, prog, { entries: [] });
  const offers: ActionOffer[] = [];
  for (const a of prog.actions) {
    rt.s = base;
    for (const self of rt.actionSelves(a.file)) {
      rt.s = base;
      rt.steps = 0;
      try {
        if (rt.allowed(a.file, a.decl, self, seat!)) offers.push({ name: a.decl.name, label: actionLabel(a.decl.name), self, file: a.file.path });
      } catch {
        // A condition that goes wrong, or asks something, does not offer the action.
      }
    }
  }
  return offers;
}

/** Takes a named action: its before rules may refuse it; in a stage with response windows the others may respond first; then its lines and its on and after rules run. */
export function takeAction(w: World, game: Game, name: string, self: Value, as: number, opts: Opts = {}): Game {
  const block = actionBlock(w, game, as);
  if (block) err(block);
  const prog = w.prog!;
  const a = prog.actions.find((x) => x.decl.name === name && (self === null ? !x.file.owner : !!x.file.owner));
  if (!a) err(`There is no action called ${name}.`);
  const base = game.steps[game.cursor].state;
  const check = new Run(w, prog, { entries: [] });
  check.s = base;
  if (a.file.owner && !check.actionSelves(a.file).some((v) => same(v, self))) err(`${actionLabel(name)} is not offered on ${valueWords(w, self)}.`);
  let allowed = false;
  try {
    allowed = check.allowed(a.file, a.decl, self, as);
  } catch (e) {
    if (e instanceof RuleError) err(e.message);
    throw e;
  }
  if (!allowed) err(`${actionLabel(name)} cannot be taken now.`);
  return guard(game, { kind: 'action', name, self, as }, opts, (out) => {
    const rt = newRun(w, out, opts, game.force)!;
    const note = actionNote(w, as, name, self);
    const st = stageOf(w, base.time[base.time.length - 1]);
    const others = seatsInPlay(w, base).filter((n) => n !== as);
    const s = runMachine(w, base, out, rt, (m) => {
      rt.s = base;
      if (base.window) {
        // A response: it takes effect at once.
        const refused = rt.action(a.file, a.decl, self, as, ALL, `${seatName(w, as)} responds: ${actionLabel(name)}.`);
        if (refused !== null) err(`Refused by the rules: ${refused}`);
        let s: GameState = { ...rt.s, window: { ...base.window, responders: base.window.responders.slice(1) }, last: as };
        s = checkEnds(w, s, m, { action: true, only: 'rest' });
        if (!s.over && rt.busy()) s = rt.settle(s, m);
        if (!s.over && s.window && s.window.responders.length === 0) s = resolveWindow(w, s, m, rt);
        return s;
      }
      if (st && st.responses && others.length) {
        // Its before rules now; the others may respond; then it is taken (`resolveWindow`).
        const refused = rt.action(a.file, a.decl, self, as, CHECK, note);
        if (refused !== null) err(`Refused by the rules: ${refused}`);
        const order = [...others.filter((n) => n > as), ...others.filter((n) => n < as)];
        let s: GameState = { ...base, rng: rt.s.rng, window: { seat: as, changes: rt.applied.map((x) => x.change), responders: order, action: { name, self } } };
        m.log(s, 'window', as, `${seatName(w, as)}’s ${actionLabel(name)} waits for responses from ${order.map((n) => seatName(w, n)).join(', then ')}.`);
        if (rt.busy()) s = rt.settle(s, m);
        return s;
      }
      const refused = rt.action(a.file, a.decl, self, as, ALL, note);
      if (refused !== null) err(`Refused by the rules: ${refused}`);
      return finishAction(w, rt.s, m, as, rt);
    });
    return commit(game, out.entries, s);
  });
}

// ---------------------------------------------------------------------------------
// Questions from the rules

/** Does an input again, with the answers given so far. */
export function perform(w: World, game: Game, input: Input, opts: Opts): Game {
  switch (input.kind) {
    case 'begin':
      return begin(w, game, opts);
    case 'act':
      return act(w, game, input.req, input.as, input.free, opts);
    case 'end-action':
      return endAction(w, game, opts);
    case 'pass':
      return pass(w, game, input.as, opts);
    case 'end-turn':
      return endTurn(w, game, input.as, input.free, opts);
    case 'action':
      return takeAction(w, game, input.name, input.self, input.as, opts);
  }
}

/**
 * The hand change behind a question that came during an action under way: worked out again
 * from the same state, so it is the same change (and the same roll). Null for any other question.
 */
export function pendingChange(w: World, game: Game): Change | null {
  const p = game.pending;
  if (!p || p.input.kind !== 'act') return null;
  const s = game.draft?.states[game.draft.states.length - 1] ?? baseFor(w, game, p.input.as);
  try {
    return changeFor(w, s, p.input.req, p.input.free).change;
  } catch {
    return null;
  }
}

/** Answers the question waiting: `picks` are the indices of the options chosen. The input is done again from the same game, now with this answer too. */
export function answer(w: World, game: Game, picks: number[]): Game {
  const p = game.pending ?? err('Nothing is being asked.');
  const n = p.ask.count;
  if (picks.length !== n || new Set(picks).size !== n || picks.some((i) => !Number.isInteger(i) || i < 0 || i >= p.ask.options.length)) err(`Choose ${n} of the ${p.ask.options.length}.`);
  return perform(w, { ...game, pending: null }, p.input, { answers: [...p.answers, picks] });
}

/** Moves through the log (SPEC: step backward and forward through the history log). */
export function stepTo(game: Game, cursor: number): Game {
  return { ...game, cursor: Math.max(0, Math.min(game.steps.length - 1, cursor)), draft: null, pending: null };
}

/** Drops the steps after the one the log is at, before playing on from there. */
export function dropLater(game: Game): Game {
  return { ...game, steps: game.steps.slice(0, game.cursor + 1) };
}

/** Sets the picks forced for the rules' next rolls and random picks. */
export function setForce(game: Game, force: Force[]): Game {
  return { ...game, force };
}

/** The properties rules declared on a thing, a node, a player or the game, with their values in a state. */
export function propertiesOf(w: World, s: GameState, v: Ref): { name: string; value: Value }[] {
  if (!w.prog) return [];
  const rt = new Run(w, w.prog, { entries: [] });
  rt.s = s;
  return rt.propertiesOf(v);
}
