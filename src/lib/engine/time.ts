import { OUTCOME_LABEL, type GameEnd, type Stage } from '../time/model';
import { applyChange, countOf, misfit, nodeOf, placeFor, placeName, placesOf, rebase, seatName, type World } from './world';
import { EngineError, isRef, propKey, type Change, type Entry, type EntryKind, type Frame, type GameState, type Ref } from './types';

/**
 * Time in play (SPEC: Turn and phase structure): the stages run in order, each going
 * through its seats; a seat's part ends as its stage says; a run ends, and the stage runs
 * again or hands back to the stage above; game-end conditions are checked after every
 * action or when a stage's run ends.
 */

export interface Out {
  entries: Entry[];
}

export function entry(kind: EntryKind, s: GameState, seat: number | null, note: string, extra: Partial<Entry> = {}): Entry {
  const f = s.time[s.time.length - 1];
  const depth = Math.max(0, s.time.length - 1);
  return { kind, depth, stage: f && f.stage ? f.stage : null, seat, changes: [], events: [], skipped: [], note, ...extra };
}

/** How many machine steps a single call may take before the playtest stops (SPEC: runaway loops are capped). */
const STEP_CAP = 1_000;

/** The stages went round with no one acting: the game stops there. */
export class Runaway extends EngineError {}

export function seatsInPlay(w: World, s: GameState): number[] {
  return Array.from({ length: w.seats }, (_, i) => i + 1).filter((n) => !s.out.includes(n));
}

const top = (s: GameState) => s.time[s.time.length - 1];
function setTop(s: GameState, patch: Partial<Frame>): GameState {
  const time = [...s.time];
  time[time.length - 1] = { ...time[time.length - 1], ...patch };
  return { ...s, time };
}

export function stageOf(w: World, f: Frame | undefined): Stage | null {
  return f && f.stage ? (w.stages.get(f.stage)?.stage ?? null) : null;
}

function children(w: World, f: Frame): Stage[] {
  const st = stageOf(w, f);
  return st ? st.stages : w.doc.stages;
}

/** The seat whose turn it is in a frame: for a simultaneous stage with no stages inside, the next seat that has not finished. */
export function frameSeat(w: World, f: Frame): number | null {
  const st = stageOf(w, f);
  if (st && st.actors === 'simultaneous' && st.stages.length === 0) return f.seats.find((x) => !f.done.includes(x)) ?? null;
  return f.seats[f.turn] ?? null;
}

/** The seat a stage taking the seat above gets: the nearest stage above with a seat. */
function seatAbove(w: World, s: GameState): number | null {
  for (let i = s.time.length - 2; i >= 0; i--) {
    const seat = frameSeat(w, s.time[i]);
    if (seat !== null) return seat;
  }
  return null;
}

/** The seats a run goes through, in order (SPEC: fixed rotation, dynamic order, simultaneous, automatic). */
function seatsFor(w: World, s: GameState, st: Stage): number[] {
  const all = seatsInPlay(w, s);
  switch (st.actors) {
    case 'automatic':
      return [];
    case 'above': {
      const seat = seatAbove(w, s);
      return seat !== null && all.includes(seat) ? [seat] : [];
    }
    case 'rotation':
    case 'simultaneous':
      return all;
    case 'dynamic': {
      if (all.length === 0) return all;
      if (st.order === 'rules') {
        // The order the stage's rules set (self.order); every seat in play, in seat order, until they set one.
        const v = s.props[propKey({ r: 'stage', id: st.id }, 'order')];
        if (!Array.isArray(v)) return all;
        const seats: number[] = [];
        for (const x of v) if (isRef(x) && x.r === 'player' && all.includes(x.seat) && !seats.includes(x.seat)) seats.push(x.seat);
        return seats;
      }
      if (st.order === 'rotate') {
        // The first seat moves on by one with each run.
        const k = ((s.starts[st.id] ?? 1) - 1) % all.length;
        return [...all.slice(k), ...all.slice(0, k)];
      }
      // Along a track: the seat whose marker is furthest along the track (its first node first, the top of a node first) goes first.
      const rank = new Map<number, number>();
      let pos = 0;
      for (const node of st.track)
        for (const place of placesOf(w, node))
          for (const id of s.places[place] ?? []) {
            pos++;
            const t = s.things[id];
            if (!t || t.owner === null || rank.has(t.owner)) continue;
            if (st.marker && t.component !== st.marker && t.template !== st.marker) continue;
            rank.set(t.owner, pos);
          }
      return [...all].sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) || a - b);
    }
  }
}

/** Which turn is under way: different for every turn of a game, so a request to end a turn ends only the turn it was made in. */
export function turnKey(w: World, s: GameState): string {
  const f = top(s);
  if (!f) return '';
  return `${s.time.length}|${f.stage}|${s.starts[f.stage] ?? 0}|${f.turn}|${frameSeat(w, f) ?? ''}|${f.done.length}`;
}

/** The turn under way, as the rules see it (the built-in name `turn`). */
export function turnRef(w: World, s: GameState): Ref {
  const f = top(s);
  return { r: 'turn', key: turnKey(w, s), seat: f ? frameSeat(w, f) : null, stage: f?.stage ?? '', depth: s.time.length - 1 };
}

/** Which run of a stage is under way, in the same way. */
export const runKey = (s: GameState, stage: string) => `stage|${stage}|${s.starts[stage] ?? 0}`;

/** What rules do as time passes (Stage 5); the interpreter (`rules.ts`) gives these to the machine. */
export interface Hooks {
  /**
   * A turn, a stage's run or the game starts or ends, and its rules run. `ending` names
   * the turn or run that is ending, so a rule asking to end it again changes nothing.
   * Returns the state, and the reason when a rule refused the end of a turn.
   */
  moment(s: GameState, m: Machine, when: 'start' | 'end', what: Ref, actor: number | null, ending?: string): { s: GameState; refused: string | null };
  /** Whether rules have asked for something (end the turn, win…) not yet done. */
  busy(): boolean;
  /** Does what rules asked for, in order. */
  settle(s: GameState, m: Machine): GameState;
  /** Changes made by hand that took effect late (a secret stage revealed): their on and after rules run now. */
  resolved(s: GameState, m: Machine, changes: readonly Change[], seat: number | null): GameState;
}

/** Machine steps: each returns the state, adding entries as it goes. */
export class Machine {
  steps = 0;
  constructor(
    readonly w: World,
    readonly out: Out,
    readonly hooks: Hooks | null = null,
  ) {}

  tick() {
    if (++this.steps > STEP_CAP) throw new Runaway('The stages go round with no one acting, so the playtest stops here.');
  }

  log(s: GameState, kind: EntryKind, seat: number | null, note: string, extra: Partial<Entry> = {}) {
    this.out.entries.push(entry(kind, s, seat, note, extra));
  }

  /** Starts the game's stages from the top. */
  start(s: GameState): GameState {
    s = { ...s, time: [{ stage: '', run: 1, seats: [], turn: 0, child: 0, actions: 0, passed: [], done: [] }] };
    if (this.hooks) {
      s = this.hooks.moment(s, this, 'start', { r: 'game' }, null).s;
      if (!s.over && this.hooks.busy()) s = this.hooks.settle(s, this);
      if (s.over) return s;
    }
    if (this.w.doc.stages.length === 0) {
      this.log(s, 'note', null, 'The game has no stages yet, so every seat may act at any time. Add stages in the project tree.');
      return s;
    }
    return this.enterChild(s);
  }

  enterChild(s: GameState): GameState {
    this.tick();
    const st = children(this.w, top(s))[top(s).child];
    s = { ...s, time: [...s.time, { stage: st.id, run: 1, seats: [], turn: 0, child: 0, actions: 0, passed: [], done: [] }] };
    return this.beginRun(s);
  }

  beginRun(s: GameState): GameState {
    this.tick();
    const st = stageOf(this.w, top(s))!;
    s = { ...s, starts: { ...s.starts, [st.id]: (s.starts[st.id] ?? 0) + 1 } };
    let seats = seatsFor(this.w, s, st);
    s = setTop(s, { seats, turn: 0, child: 0, actions: 0, passed: [], done: [] });
    const runs = st.runs === null || st.runs > 1 ? ` (run ${top(s).run})` : '';
    this.log(s, 'stage', null, `${st.name}${runs} begins.`);
    if (this.hooks) {
      // Its start rules run first; they may set who acts (an order set by rules), or move markers along a track.
      const key = runKey(s, st.id);
      s = this.hooks.moment(s, this, 'start', { r: 'stage', id: st.id }, seatAbove(this.w, s)).s;
      if (!s.over && this.hooks.busy()) s = this.hooks.settle(s, this);
      if (s.over || top(s)?.stage !== st.id || runKey(s, st.id) !== key) return s;
      seats = seatsFor(this.w, s, st);
      s = setTop(s, { seats });
    }
    if (st.stages.length) {
      if (st.actors !== 'automatic' && seats.length === 0) return this.endRun(s);
      if (seats.length) this.log(s, 'turn', seats[0], `${seatName(this.w, seats[0])}’s turn in ${st.name}.`);
      return this.enterChild(s);
    }
    if (st.actors === 'automatic') {
      if (!this.w.prog) this.log(s, 'note', null, `${st.name} is automatic: no seat acts in it, so only its rules do anything.`);
      return this.endRun(s);
    }
    if (seats.length === 0) return this.endRun(s);
    return this.beginTurn(s);
  }

  /** A seat's part of a stage with no stages inside begins; it may end at once (a node already empty). */
  beginTurn(s: GameState): GameState {
    this.tick();
    const f = top(s);
    const st = stageOf(this.w, f)!;
    const seat = frameSeat(this.w, f);
    if (seat === null) return this.endRun(s);
    s = setTop(s, { actions: 0 });
    this.log(s, 'turn', seat, st.actors === 'simultaneous' ? `${seatName(this.w, seat)} acts in ${st.name}.` : `${seatName(this.w, seat)}’s turn in ${st.name}.`);
    if (this.hooks) {
      const key = turnKey(this.w, s);
      s = this.hooks.moment(s, this, 'start', turnRef(this.w, s), seat).s;
      if (!s.over && this.hooks.busy()) s = this.hooks.settle(s, this);
      if (s.over || turnKey(this.w, s) !== key) return s;
    }
    const why = turnOver(this.w, s, seat);
    if (why) {
      this.log(s, 'note', seat, why);
      return this.endTurn(s);
    }
    return s;
  }

  /** The current seat's part ends; the next seat's begins, or the run ends. */
  endTurn(s: GameState): GameState {
    this.tick();
    if (this.hooks) {
      // The turn's end rules run while it is still the turn; a before rule may refuse it.
      const key = turnKey(this.w, s);
      const r = this.hooks.moment(s, this, 'end', turnRef(this.w, s), frameSeat(this.w, top(s)), key);
      if (r.refused !== null) {
        this.log(r.s, 'refused', frameSeat(this.w, top(r.s)), `The turn does not end: ${r.refused}`);
        return r.s;
      }
      s = r.s;
      if (!s.over && this.hooks.busy()) s = this.hooks.settle(s, this);
      if (s.over || turnKey(this.w, s) !== key) return s;
    }
    const f = top(s);
    const st = stageOf(this.w, f)!;
    const seat = frameSeat(this.w, f);
    if (st.actors === 'simultaneous') {
      s = setTop(s, { done: seat === null ? f.done : [...f.done, seat], actions: 0 });
      if (frameSeat(this.w, top(s)) === null) {
        if (st.secret) s = this.reveal(s);
        if (s.over) return s;
        return this.endRun(s);
      }
      return this.beginTurn(s);
    }
    const inPlay = (n: number) => !s.out.includes(n);
    if (st.end.by === 'passed') {
      const order = f.seats;
      for (let k = 1; k <= order.length; k++) {
        const i = (f.turn + k) % order.length;
        if (!f.passed.includes(order[i]) && inPlay(order[i])) {
          s = setTop(s, { turn: i, actions: 0 });
          return this.beginTurn(s);
        }
      }
      return this.endRun(s);
    }
    let next = f.turn + 1;
    while (next < f.seats.length && !inPlay(f.seats[next])) next++;
    if (next >= f.seats.length) return this.endRun(s);
    s = setTop(s, { turn: next, actions: 0 });
    return this.beginTurn(s);
  }

  /** A run of a stage ends: conditions checked at it are looked at, then it runs again or hands back. */
  endRun(s: GameState): GameState {
    this.tick();
    const f = top(s);
    const st = stageOf(this.w, f);
    if (!st) {
      // Every stage at the top has run.
      s = { ...s, over: { winners: [], text: 'The stages have all run, and no condition ended the game.', by: null } };
      this.log(s, 'end', null, s.over!.text);
      return s;
    }
    s = { ...s, ends: { ...s.ends, [st.id]: (s.ends[st.id] ?? 0) + 1 } };
    this.log(s, 'stage', null, `${st.name} ends.`);
    if (this.hooks) {
      const key = runKey(s, st.id);
      s = this.hooks.moment(s, this, 'end', { r: 'stage', id: st.id }, seatAbove(this.w, s), key).s;
      if (!s.over && this.hooks.busy()) s = this.hooks.settle(s, this);
      if (s.over || top(s)?.stage !== st.id || runKey(s, st.id) !== key) return s;
    }
    s = checkEnds(this.w, s, this, { stage: st.id });
    if (s.over) return s;
    if (st.runs === null || f.run < st.runs) {
      s = setTop(s, { run: f.run + 1 });
      return this.beginRun(s);
    }
    s = { ...s, time: s.time.slice(0, -1) };
    return this.childDone(s);
  }

  /** A stage inside another has ended: the next one inside runs, or the next seat's pass, or the run ends. */
  childDone(s: GameState): GameState {
    this.tick();
    const f = top(s);
    const list = children(this.w, f);
    if (f.child + 1 < list.length) {
      s = setTop(s, { child: f.child + 1 });
      return this.enterChild(s);
    }
    const st = stageOf(this.w, f);
    if (st && f.turn + 1 < f.seats.length) {
      let next = f.turn + 1;
      while (next < f.seats.length && s.out.includes(f.seats[next])) next++;
      if (next < f.seats.length) {
        s = setTop(s, { turn: next, child: 0 });
        this.log(s, 'turn', f.seats[next], `${seatName(this.w, f.seats[next])}’s turn in ${st.name}.`);
        return this.enterChild(s);
      }
    }
    return this.endRun(s);
  }

  /** A secret simultaneous stage ends: every seat's hidden actions take effect, seat by seat. */
  reveal(s: GameState): GameState {
    const applied: Change[] = [];
    const skipped: Change[] = [];
    for (const seat of Object.keys(s.sealed).map(Number).sort((a, b) => a - b))
      for (const action of s.sealed[seat])
        for (const raw of action) {
          const ch = rebase(s, raw);
          if (misfit(this.w, s, ch)) skipped.push(raw);
          else {
            s = applyChange(s, ch);
            applied.push(ch);
          }
        }
    s = { ...s, sealed: {} };
    this.log(s, 'reveal', null, skipped.length ? `Every seat’s actions are revealed; ${skipped.length} no longer fit and are skipped.` : 'Every seat’s actions are revealed.', { changes: applied, skipped });
    if (this.hooks) s = this.hooks.resolved(s, this, applied, null);
    return checkEnds(this.w, s, this, { action: true });
  }
}

export function newMachine(w: World, out: Out, hooks: Hooks | null = null) {
  return new Machine(w, out, hooks);
}

/** Why the acting seat's turn is over by its stage's end, or null. */
export function turnOver(w: World, s: GameState, seat: number): string | null {
  const f = top(s);
  const st = stageOf(w, f);
  if (!st || st.stages.length) return null;
  const e = st.end;
  if (e.by === 'empty' && e.node) {
    // A secret stage counts the seat's own hidden actions.
    let mine = s;
    for (const action of s.sealed[seat] ?? []) for (const ch of action) if (!misfit(w, mine, ch)) mine = applyChange(mine, ch);
    const place = placeFor(w, e.node, seat);
    if (e.resource ? countOf(mine, place, e.resource) <= 0 : (mine.places[place] ?? []).length === 0)
      return `${placeName(w, place)} has run out, so ${seatName(w, seat)}’s part of ${st.name} is over.`;
  }
  return null;
}

/** Whether a turn has reached its stage's number of actions. */
export function actionsUsed(w: World, s: GameState): boolean {
  const f = top(s);
  const st = stageOf(w, f);
  if (!st || st.stages.length) return false;
  const e = st.end;
  return (e.by === 'actions' || e.by === 'passed') && e.count !== null && f.actions >= e.count;
}

export function countAction(s: GameState): GameState {
  return s.time.length ? setTop(s, { actions: top(s).actions + 1 }) : s;
}

export function markPassed(s: GameState, seat: number): GameState {
  return setTop(s, { passed: [...top(s).passed, seat] });
}

// ---------------------------------------------------------------------------------
// Game end and victory (SPEC: Game end and victory)

/** Which seats a condition is met for: the seats concerned, [] when met for no seat in particular, or null when not met. */
function metFor(w: World, s: GameState, g: GameEnd): number[] | null {
  const cmp = (v: number) => (g.compare === 'at_least' ? v >= g.value : v <= g.value);
  const acting = s.last !== null ? [s.last] : [];
  switch (g.kind) {
    case 'count':
    case 'things': {
      if (!g.node || (g.kind === 'count' && !g.resource)) return null;
      const info = w.nodes.get(g.node);
      if (!info) return null;
      const value = (place: string) => (g.kind === 'count' ? countOf(s, place, g.resource!) : (s.places[place] ?? []).length);
      if (info.perSeat) {
        const seats = seatsInPlay(w, s).filter((seat) => cmp(value(placeFor(w, g.node!, seat))));
        return seats.length ? seats : null;
      }
      return cmp(value(g.node)) ? acting : null;
    }
    case 'stage_runs':
      return g.stage && (s.ends[g.stage] ?? 0) >= g.value ? acting : null;
    case 'repeat': {
      const most = Math.max(0, ...Object.values(s.seen));
      return most >= g.value ? acting : null;
    }
    case 'one_left': {
      const left = seatsInPlay(w, s);
      return w.seats > 1 && left.length === 1 ? left : null;
    }
  }
}

/**
 * Looks at the conditions due now and settles what they decide. After an action, `only`
 * picks the repeated-position conditions (looked at once the turn has moved on, since a
 * position includes whose turn it is) or the rest (looked at before it moves on).
 */
export function checkEnds(w: World, s: GameState, m: { log: Machine['log'] }, when: { action: true; only?: 'repeat' | 'rest' } | { stage: string }): GameState {
  for (const g of w.doc.gameEnds) {
    if (s.over) return s;
    const due =
      'stage' in when
        ? g.check === when.stage || (g.kind === 'stage_runs' && g.stage === when.stage && g.check === null)
        : g.check === null && g.kind !== 'stage_runs' && (when.only === undefined || (when.only === 'repeat') === (g.kind === 'repeat'));
    if (!due) continue;
    const seats = metFor(w, s, g);
    if (seats === null) continue;
    s = decide(w, s, m, g, seats);
  }
  return s;
}

function decide(w: World, s: GameState, m: { log: Machine['log'] }, g: GameEnd, concerned: number[]): GameState {
  const names = (list: number[]) => list.map((n) => seatName(w, n)).join(' and ');
  const finish = (winners: number[], text: string) => {
    const next = { ...s, over: { winners, text, by: g.id } };
    m.log(next, 'end', null, text);
    return next;
  };
  const why = g.name || g.id;
  switch (g.outcome) {
    case 'seat_wins':
      return concerned.length ? finish(concerned, `${why}: ${names(concerned)} ${concerned.length === 1 ? 'wins' : 'win'}.`) : finish([], `${why}: the game ends, with no seat concerned to win it.`);
    case 'seat_out': {
      const going = concerned.filter((n) => !s.out.includes(n));
      if (!going.length) return s;
      s = { ...s, out: [...s.out, ...going] };
      m.log(s, 'out', going[0], `${why}: ${names(going)} ${going.length === 1 ? 'is' : 'are'} out.`);
      if (seatsInPlay(w, s).length === 0) return finish([], 'Every seat is out: no one wins.');
      return checkEnds(w, s, m, { action: true });
    }
    case 'all_win':
      return finish(seatsInPlay(w, s), `${why}: everyone wins together.`);
    case 'all_lose':
      return finish([], `${why}: everyone loses together.`);
    case 'draw':
      return finish([], `${why}: the game ends with no winner.`);
    case 'highest':
    case 'lowest': {
      if (!g.scoreNode || !g.scoreResource || !nodeOf(w, g.scoreNode)?.perSeat) return finish([], `${why}: the game ends; no per-seat count is set to compare, so there is no winner.`);
      const scores = seatsInPlay(w, s).map((seat) => ({ seat, n: countOf(s, placeFor(w, g.scoreNode!, seat), g.scoreResource!) }));
      const best = g.outcome === 'highest' ? Math.max(...scores.map((x) => x.n)) : Math.min(...scores.map((x) => x.n));
      const winners = scores.filter((x) => x.n === best).map((x) => x.seat);
      const res = w.doc.resources.find((r) => r.id === g.scoreResource)?.name ?? g.scoreResource;
      return finish(winners, `${why}: ${OUTCOME_LABEL[g.outcome].toLowerCase()}. ${names(winners)} ${winners.length === 1 ? 'wins' : 'share the win'} with ${best} ${res}.`);
    }
  }
}

// ---------------------------------------------------------------------------------
// Positions (SPEC: history-based results, such as a repeated position)

function fingerprint(text: string): string {
  let h1 = 0xdeadbeef ^ text.length;
  let h2 = 0x41c6ce57 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** A position: what lies where (copies of one component are alike), the counts, and whose turn it is in which stage. */
export function positionKey(w: World, s: GameState): string {
  const places = Object.keys(s.places)
    .sort()
    .filter((p) => s.places[p].length)
    .map((p) => `${p}:${s.places[p].map((id) => `${s.things[id].component}/${s.things[id].face}/${s.things[id].owner ?? ''}`).join(',')}`);
  const counts = Object.keys(s.counts)
    .sort()
    .map((p) => `${p}:${Object.keys(s.counts[p]).sort().map((r) => `${r}=${s.counts[p][r]}`).join(',')}`);
  const time = s.time.map((f) => `${f.stage}/${f.child}/${frameSeat(w, f) ?? ''}`).join('>');
  return fingerprint(`${places.join(';')}|${counts.join(';')}|${time}`);
}

export function recordPosition(w: World, s: GameState): GameState {
  const key = positionKey(w, s);
  return { ...s, seen: { ...s.seen, [key]: (s.seen[key] ?? 0) + 1 } };
}
