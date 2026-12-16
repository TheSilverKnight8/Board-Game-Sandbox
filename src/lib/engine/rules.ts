import type { Decl, Expr, Stmt, TypeExpr } from '../lang/ast';
import { BUILTIN_VALUES, LIBRARY_PATH } from '../lang/library';
import { lineCol, type DefineInfo, type Program, type SourceFile } from '../lang/program';
import type { PropInfo } from '../lang/env';
import { randomIndex, shuffled } from './random';
import { entry, frameSeat, markPassed, runKey, seatsInPlay, stageOf, turnKey, turnRef, type Hooks, type Machine, type Out } from './time';
import { isRef, parsePlace, placeOf, propKey, refKey, type Ask, type Change, type Control, type Entry, type Force, type GameState, type Place, type Ref, type Value } from './types';
import { applyChange, countOf, misfit, nodeOf, outOfLimits, placeName, placesOf, rebase, refusedBy, seatName, type World } from './world';

/**
 * The interpreter (SPEC: Rules and scripting; the plan approved at the start of Stage 5).
 * Rules answer events: `before` rules run first and may refuse the event, then the event
 * takes effect, then the `on` rules and the `after` rules run. Every change a rule makes
 * goes into the log under that rule. Randomness comes only from the game's seeded
 * generator, or from a pick the designer forced. An `ask` stops everything until the
 * player answers; the input is then done again from the start with the answer, which gives
 * the same game because everything else is fixed. What rules ask to happen to time (end
 * the turn, pass, win, lose, end a stage or the game) happens once the event that led to
 * it is done.
 */

/** How many steps the rules may take for one thing a player does (SPEC: runaway loops are capped). */
export const RULE_STEP_CAP = 10_000;

/** A rule went wrong while running: the action is refused, with where and why. */
export class RuleError extends Error {
  constructor(
    message: string,
    readonly where: string,
  ) {
    super(where ? `${where}: ${message}` : message);
  }
}

/** The rules asked a player something: the input stops here until it is answered. */
export class Paused {
  constructor(
    readonly ask: Ask,
    readonly state: GameState,
  ) {}
}

class Refused {
  constructor(readonly reason: string) {}
}

class Ret {
  constructor(readonly value: Value) {}
}

interface Ctx {
  file: SourceFile;
  vars: Map<string, Value>[];
  self: Value;
  actor: number | null;
  chosen: Value | undefined;
  its: Value[];
}

export interface RuleEvent {
  name: string;
  details: Value[];
}

/** Which parts of an event run: its before rules, the change itself, its on and after rules. */
interface Phases {
  before: boolean;
  apply: boolean;
  after: boolean;
}
export const ALL: Phases = { before: true, apply: true, after: true };
export const BEFORE: Phases = { before: true, apply: true, after: false };
export const CHECK: Phases = { before: true, apply: false, after: false };
export const REST: Phases = { before: false, apply: true, after: true };
export const AFTER: Phases = { before: false, apply: false, after: true };

const ruleIndex = new WeakMap<Program, Map<string, { file: SourceFile; decl: Decl & { k: 'rule' } }[]>>();

function rulesOf(prog: Program, when: string, event: string) {
  let index = ruleIndex.get(prog);
  if (!index) {
    index = new Map();
    for (const r of prog.rules) {
      const key = `${r.decl.when} ${r.decl.event}`;
      index.set(key, [...(index.get(key) ?? []), r]);
    }
    ruleIndex.set(prog, index);
  }
  return index.get(`${when} ${event}`) ?? [];
}

/** Whether two values are the same. */
export function same(a: Value, b: Value): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (isRef(a) && isRef(b)) return refKey(a) === refKey(b);
  return false;
}

const thingRef = (id: string): Ref => ({ r: 'thing', id });
const nodeRef = (place: Place): Ref => ({ r: 'node', place });
const playerRef = (seat: number): Ref => ({ r: 'player', seat });

/** The events a change made by hand announces, for the rules to answer. */
export function changeEvents(ch: Change): RuleEvent[] {
  switch (ch.kind) {
    case 'move':
      return [{ name: 'move', details: [thingRef(ch.thing), nodeRef(ch.from), nodeRef(ch.to), ch.channel ? { r: 'channel', id: ch.channel } : null] }];
    case 'face':
      return ch.how === 'flip' ? [{ name: 'flip', details: [thingRef(ch.thing), ch.from, ch.to] }] : [{ name: 'roll', details: [[thingRef(ch.thing)]] }];
    case 'shuffle':
      return [{ name: 'shuffle', details: [nodeRef(ch.place)] }];
    case 'count':
      if (ch.to === ch.from) return [];
      return [{ name: ch.to > ch.from ? 'add' : 'remove', details: [nodeRef(ch.place), { r: 'resource', id: ch.resource }, Math.abs(ch.to - ch.from)] }];
    case 'transfer':
      return [
        { name: 'remove', details: [nodeRef(ch.from), { r: 'resource', id: ch.resource }, ch.amount] },
        { name: 'add', details: [nodeRef(ch.to), { r: 'resource', id: ch.resource }, ch.amount] },
      ];
    case 'owner':
    case 'prop':
      return [];
  }
}

/** A value in words, for notes and messages. */
export function valueWords(w: World, v: Value): string {
  if (v === null) return 'nothing';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'number') return String(Math.round(v * 1e6) / 1e6);
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.length ? v.map((x) => valueWords(w, x)).join(', ') : 'nothing';
  switch (v.r) {
    case 'thing': {
      const c = w.components.get(v.id.slice(0, v.id.lastIndexOf('#')));
      return c?.component.name || v.id;
    }
    case 'node':
      return placeName(w, v.place);
    case 'zone': {
      const z = w.doc.zones.find((x) => x.id === v.id);
      return `${z?.name || v.id}${v.seat === null ? '' : ` (${seatName(w, v.seat)})`}`;
    }
    case 'player':
      return seatName(w, v.seat);
    case 'stage':
      return w.stages.get(v.id)?.stage.name ?? v.id;
    case 'channel':
      return v.id;
    case 'turn':
      return v.seat === null ? 'the turn' : `${seatName(w, v.seat)}’s turn`;
    case 'resource':
      return w.doc.resources.find((r) => r.id === v.id)?.name ?? v.id;
    case 'id': {
      const d = w.doc;
      const named = [...d.templates, ...d.nodeTypes, ...d.channelTypes, ...d.kinds, ...d.templates.flatMap((t) => t.components)].find((x) => x.id === v.id);
      return named?.name || v.id;
    }
    case 'game':
      return 'the game';
  }
}

/** Where in the rules an offset is: “rules/game.rules line 4”. */
export function placeIn(file: SourceFile, offset: number): string {
  const line = lineCol(file.text, offset).line;
  return file.path === LIBRARY_PATH ? `the starter library, line ${line}` : `${file.path} line ${line}`;
}

/** One run of the rules for one input. It keeps the state while it works, and gives it back. */
export class Run implements Hooks {
  s!: GameState;
  actor: number | null = null;
  steps = 0;
  controls: Control[] = [];
  /** Turns and runs whose end is under way, so a rule asking to end them again changes nothing. */
  ending = new Set<string>();
  private askIndex = 0;
  private forceIndex = 0;
  /** The log entry the changes being made go into. */
  entry: Entry | null = null;
  /** Every change made, with the state just after it, for the action being made. */
  applied: { change: Change; state: GameState }[] = [];
  private here: { file: SourceFile; at: number } | null = null;

  constructor(
    readonly w: World,
    readonly prog: Program,
    readonly out: Out,
    readonly answers: readonly number[][] = [],
    readonly force: readonly Force[] = [],
  ) {}

  // -------------------------------------------------------------------------------
  // Errors and limits

  where(): string {
    return this.here ? placeIn(this.here.file, this.here.at) : '';
  }

  err(message: string): never {
    throw new RuleError(message, this.where());
  }

  tick() {
    if (++this.steps > RULE_STEP_CAP) this.err(`The rules took more than ${RULE_STEP_CAP.toLocaleString('en')} steps for one thing a player did; a loop may never end.`);
  }

  // -------------------------------------------------------------------------------
  // The log

  log(kind: Entry['kind'], note: string, extra: Partial<Entry> = {}): Entry {
    const e = entry(kind, this.s, this.actor, note, { depth: Math.max(0, this.s.time.length - 1) + 1, ...extra });
    this.out.entries.push(e);
    return e;
  }

  apply(ch: Change) {
    this.s = applyChange(this.s, ch);
    this.entry?.changes.push(ch);
    this.applied.push({ change: ch, state: this.s });
  }

  // -------------------------------------------------------------------------------
  // Events

  /** Whether any rule answers an event, so time can skip the work when none does. */
  answers_(event: string): boolean {
    return rulesOf(this.prog, 'before', event).length + rulesOf(this.prog, 'on', event).length + rulesOf(this.prog, 'after', event).length > 0;
  }

  /**
   * An event happens: its before rules (which may refuse it), the change, then its on and
   * after rules. Returns the reason when a before rule refused it, else null.
   */
  fire(events: readonly RuleEvent[], apply: (() => void) | null, refusable: boolean | string, phases: Phases = ALL): string | null {
    this.tick();
    if (phases.before)
      for (const ev of events) {
        try {
          this.runRules('before', ev);
        } catch (e) {
          if (!(e instanceof Refused)) throw e;
          if (refusable !== true) this.err(typeof refusable === 'string' ? refusable : `${ev.name} cannot be refused.`);
          return e.reason;
        }
      }
    if (phases.apply) apply?.();
    if (phases.after) {
      for (const ev of events) this.runRules('on', ev);
      for (const ev of events) this.runRules('after', ev);
    }
    return null;
  }

  private runRules(when: 'before' | 'on' | 'after', ev: RuleEvent) {
    for (const { file, decl } of rulesOf(this.prog, when, ev.name))
      for (const bind of this.bindings(file, decl, ev.details)) {
        const ctx: Ctx = { file, vars: [bind.vars], self: bind.self, actor: this.actor, chosen: undefined, its: [] };
        this.here = { file, at: decl.from };
        if (decl.cond && !this.truth(ctx, decl.cond)) continue;
        const start = this.out.entries.length;
        const saved = this.entry;
        this.entry = this.log('rule', `${placeIn(file, decl.from)}: ${when} ${ev.name}`);
        try {
          this.block(ctx, decl.body);
        } finally {
          this.entry = saved;
          // A rule that changed nothing leaves no line (nor does its part after an answer).
          const mine = this.out.entries.slice(start);
          this.out.entries.splice(start, mine.length, ...mine.filter((x) => x.kind !== 'rule' || x.changes.length > 0));
        }
      }
  }

  /** The ways a rule matches an event's details: one per thing it is written on, with the names its head gives. */
  private bindings(file: SourceFile, d: Decl & { k: 'rule' }, details: readonly Value[]): { self: Value; vars: Map<string, Value> }[] {
    const owner = file.owner;
    let selves: Value[] = [null];
    if (owner) {
      const at = d.params.findIndex((p) => p.match?.k === 'self');
      if (at >= 0) {
        const v = details[at] ?? null;
        selves = v !== null && this.isInstance(file, v) ? [v] : [];
      } else selves = this.instances(file);
    }
    const out: { self: Value; vars: Map<string, Value> }[] = [];
    for (const self of selves) {
      const vars = new Map<string, Value>();
      const ctx: Ctx = { file, vars: [vars], self, actor: this.actor, chosen: undefined, its: [] };
      let ok = true;
      for (let i = 0; i < d.params.length && ok; i++) {
        const p = d.params[i];
        const v = details[i] ?? null;
        if (p.name && BUILTIN_VALUES[p.name]) ok = same(v, this.builtin(ctx, p.name));
        else if (p.name) {
          if (p.type && !this.isType(v, p.type)) ok = false;
          else vars.set(p.name, v);
        } else if (p.match) {
          if (p.match.k === 'self') ok = same(v, self);
          else {
            this.here = { file, at: p.match.from };
            ok = same(v, this.eval(ctx, p.match));
          }
        }
      }
      if (ok) out.push({ self, vars });
    }
    return out;
  }

  /** What a file's rules are written on, in play: every thing of a template or component, every node of a type, every channel of a type, or the stage. */
  private instances(file: SourceFile): Value[] {
    const o = file.owner!;
    switch (o.kind) {
      case 'template':
        return Object.values(this.s.things)
          .filter((t) => t.template === o.id)
          .map((t) => thingRef(t.id));
      case 'component':
        return Object.values(this.s.things)
          .filter((t) => t.component === o.id)
          .map((t) => thingRef(t.id));
      case 'node_type':
        return [...this.w.nodes.values()].filter((n) => n.node.type === o.id).flatMap((n) => placesOf(this.w, n.node.id).map(nodeRef));
      case 'channel_type':
        return this.w.channels.filter((c) => c.channel.type === o.id).map((c) => ({ r: 'channel', id: c.channel.id }) as Ref);
      case 'stage':
        return [{ r: 'stage', id: o.id }];
    }
  }

  private isInstance(file: SourceFile, v: Value): boolean {
    const o = file.owner!;
    if (!isRef(v)) return false;
    switch (o.kind) {
      case 'template':
        return v.r === 'thing' && this.s.things[v.id]?.template === o.id;
      case 'component':
        return v.r === 'thing' && this.s.things[v.id]?.component === o.id;
      case 'node_type':
        return v.r === 'node' && nodeOf(this.w, v.place)?.node.type === o.id;
      case 'channel_type':
        return v.r === 'channel' && this.w.channels.some((c) => c.channel.id === v.id && c.channel.type === o.id);
      case 'stage':
        return v.r === 'stage' && v.id === o.id;
    }
  }

  // -------------------------------------------------------------------------------
  // What the engine asks of the rules

  /** A change made by hand: its before rules, the change, and (unless `phases` says otherwise) its on and after rules. */
  hand(change: Change, actor: number, phases: Phases): string | null {
    this.actor = actor;
    return this.fire(
      changeEvents(change),
      () => {
        const ch = rebase(this.s, change);
        const why = misfit(this.w, this.s, ch);
        if (why) this.err(`A rule changed the game, so this no longer fits: ${why}`);
        this.apply(ch);
      },
      true,
      phases,
    );
  }

  /** A named action is taken: its before rules, its own lines, then its on and after rules. */
  action(file: SourceFile, decl: Decl & { k: 'action' }, self: Value, seat: number, phases: Phases, note: string): string | null {
    this.actor = seat;
    const details: Value[] = file.owner ? [self, playerRef(seat)] : [playerRef(seat)];
    let e: Entry | null = null;
    const refused = this.fire(
      [{ name: decl.name, details }],
      () => {
        e = this.log('action', note, { depth: Math.max(0, this.s.time.length - 1), seat });
        const saved = this.entry;
        this.entry = e;
        try {
          this.block({ file, vars: [new Map()], self, actor: seat, chosen: undefined, its: [] }, decl.body);
        } finally {
          this.entry = saved;
        }
      },
      true,
      phases,
    );
    return refused;
  }

  /** Whether a named action may be taken: its `if` holds for the seat (and the thing it is written on). */
  allowed(file: SourceFile, decl: Decl & { k: 'action' }, self: Value, seat: number): boolean {
    if (!decl.cond) return true;
    const saved = this.actor;
    this.actor = seat;
    try {
      this.here = { file, at: decl.from };
      return this.truth({ file, vars: [new Map()], self, actor: seat, chosen: undefined, its: [] }, decl.cond);
    } finally {
      this.actor = saved;
    }
  }

  /** The things a file's actions are offered on (every card of a template, every node of a type…). */
  actionSelves(file: SourceFile): Value[] {
    return file.owner ? this.instances(file) : [null];
  }

  moment(s: GameState, m: Machine, when: 'start' | 'end', what: Ref, actor: number | null, ending?: string): { s: GameState; refused: string | null } {
    void m;
    if (ending) this.ending.add(ending);
    if (!this.answers_(when)) return { s, refused: null };
    this.s = s;
    const saved = this.actor;
    this.actor = actor;
    try {
      const refusable = when === 'end' && what.r === 'turn' ? true : `Only the end of a turn can be refused; this is the ${when} of ${valueWords(this.w, what)}.`;
      const refused = this.fire([{ name: when, details: [what] }], null, refusable);
      return { s: this.s, refused };
    } finally {
      this.actor = saved;
    }
  }

  resolved(s: GameState, m: Machine, changes: readonly Change[], seat: number | null): GameState {
    void m;
    this.s = s;
    const saved = this.actor;
    this.actor = seat;
    try {
      for (const ch of changes) if (!ch.rule) this.fire(changeEvents(ch), null, true, AFTER);
      return this.s;
    } finally {
      this.actor = saved;
    }
  }

  busy(): boolean {
    return this.controls.length > 0;
  }

  /** Does what the rules asked for once their event was done, in order. */
  settle(s: GameState, m: Machine): GameState {
    this.s = s;
    while (this.controls.length && !this.s.over) {
      const c = this.controls.shift()!;
      this.s = this.control(c, m);
    }
    if (this.s.over) this.controls = [];
    return this.s;
  }

  private control(c: Control, m: Machine): GameState {
    const w = this.w;
    let s = this.s;
    switch (c.kind) {
      case 'end-turn':
        if (this.ending.has(c.key) || turnKey(w, s) !== c.key) return s;
        return m.endTurn(s);
      case 'end-stage': {
        const i = s.time.findIndex((f) => f.stage === c.stage);
        const name = w.stages.get(c.stage)?.stage.name ?? c.stage;
        if (i < 0) {
          this.log('note', `${name} is not under way, so the rules cannot end it.`);
          return this.s;
        }
        if (this.ending.has(runKey(s, c.stage))) return s;
        s = { ...s, time: s.time.slice(0, i + 1) };
        m.log(s, 'note', null, `The rules end ${name}.`);
        return m.endRun(s);
      }
      case 'end-game':
        s = { ...s, over: { winners: [], text: 'The rules end the game, with no winner.', by: 'rules' } };
        m.log(s, 'end', null, s.over!.text);
        return s;
      case 'pass': {
        const f = s.time[s.time.length - 1];
        if (!f || !f.stage || frameSeat(w, f) !== c.seat || s.window) {
          this.log('note', `${seatName(w, c.seat)} is not the seat whose turn it is, so the rules’ pass does nothing.`);
          return this.s;
        }
        this.actor = c.seat;
        const refused = this.fire(
          [{ name: 'pass', details: [playerRef(c.seat)] }],
          () => {
            this.s = markPassed(this.s, c.seat);
            m.log(this.s, 'pass', c.seat, `${seatName(w, c.seat)} passes.`);
          },
          true,
        );
        if (refused !== null) {
          this.log('refused', `${seatName(w, c.seat)} does not pass: ${refused}`);
          return this.s;
        }
        return m.endTurn(this.s);
      }
      case 'win': {
        const winners = c.seats.filter((n) => !s.out.includes(n));
        const names = winners.map((n) => seatName(w, n)).join(' and ');
        s = { ...s, over: { winners, text: winners.length ? `${names} ${winners.length === 1 ? 'wins' : 'win'}.` : 'The game ends, with no seat left to win it.', by: 'rules' } };
        m.log(s, 'end', null, s.over!.text);
        this.s = s;
        this.fire([{ name: 'win', details: [winners.map(playerRef)] }], null, false);
        return this.s;
      }
      case 'lose': {
        const going = c.seats.filter((n) => !s.out.includes(n));
        if (!going.length) return s;
        s = { ...s, out: [...s.out, ...going] };
        m.log(s, 'out', going[0], `${going.map((n) => seatName(w, n)).join(' and ')} ${going.length === 1 ? 'loses and is' : 'lose and are'} out.`);
        this.s = s;
        this.fire([{ name: 'lose', details: [going.map(playerRef)] }], null, false);
        s = this.s;
        if (seatsInPlay(w, s).length === 0) {
          s = { ...s, over: { winners: [], text: 'Every seat is out: no one wins.', by: 'rules' } };
          m.log(s, 'end', null, s.over!.text);
          return s;
        }
        const f = s.time[s.time.length - 1];
        const seat = f && f.stage ? frameSeat(w, f) : null;
        // The seat whose turn it was is out: play moves on.
        if (seat !== null && s.out.includes(seat) && stageOf(w, f)?.stages.length === 0) return m.endTurn(s);
        return s;
      }
    }
  }

  // -------------------------------------------------------------------------------
  // Statements

  private block(ctx: Ctx, list: readonly Stmt[]): Ret | undefined {
    ctx.vars.push(new Map());
    try {
      for (const st of list) {
        const r = this.stmt(ctx, st);
        if (r) return r;
      }
      return undefined;
    } finally {
      ctx.vars.pop();
    }
  }

  private stmt(ctx: Ctx, st: Stmt): Ret | undefined {
    this.here = { file: ctx.file, at: st.from };
    this.tick();
    switch (st.k) {
      case 'if':
        for (const b of st.branches) if (this.truth(ctx, b.cond)) return this.block(ctx, b.body);
        return st.otherwise ? this.block(ctx, st.otherwise) : undefined;
      case 'for': {
        const list = this.list(ctx, st.list);
        for (const item of list) {
          ctx.vars.push(new Map([[st.name, item]]));
          try {
            for (const x of st.body) {
              const r = this.stmt(ctx, x);
              if (r) return r;
            }
          } finally {
            ctx.vars.pop();
          }
        }
        return undefined;
      }
      case 'repeat': {
        const n = this.whole(ctx, st.count, 'How many times');
        for (let i = 0; i < n; i++) {
          const r = this.block(ctx, st.body);
          if (r) return r;
          this.here = { file: ctx.file, at: st.from };
          this.tick();
        }
        return undefined;
      }
      case 'while':
        while (this.truth(ctx, st.cond)) {
          const r = this.block(ctx, st.body);
          if (r) return r;
          this.here = { file: ctx.file, at: st.from };
          this.tick();
        }
        return undefined;
      case 'return':
        return new Ret(st.value ? this.eval(ctx, st.value) : null);
      case 'move': {
        const things = this.things(ctx, st.what);
        const to = this.place(ctx, st.dest, 'Where it goes');
        for (const id of things) this.moveThing(id, to);
        return undefined;
      }
      case 'flip': {
        const things = this.things(ctx, st.what);
        const face = st.face ? this.text(ctx, st.face, 'The face') : null;
        for (const id of things) this.flipThing(id, face);
        return undefined;
      }
      case 'roll':
        this.rollThings(this.things(ctx, st.what));
        return undefined;
      case 'shuffle':
        this.shufflePlace(this.place(ctx, st.what, 'What is shuffled'));
        return undefined;
      case 'add':
      case 'remove': {
        const amount = this.whole(ctx, st.amount, 'How many');
        const res = this.eval(ctx, st.resource);
        if (!isRef(res) || res.r !== 'resource') this.err('The resource is nothing here.');
        const place = this.place(ctx, st.node, st.k === 'add' ? 'Where it is added' : 'Where it is removed from');
        this.countChange(st.k, place, res.id, amount);
        return undefined;
      }
      case 'note':
        this.log('note', valueWords(this.w, this.eval(ctx, st.text)));
        return undefined;
      case 'ask':
        this.ask(ctx, st);
        return undefined;
      case 'pass':
        if (ctx.actor === null) this.err('No player is acting here, so no one can pass.');
        this.controls.push({ kind: 'pass', seat: ctx.actor });
        return undefined;
      case 'end': {
        const v = this.eval(ctx, st.what);
        if (!isRef(v)) this.err('There is nothing to end here.');
        if (v.r === 'turn') this.controls.push({ kind: 'end-turn', key: v.key });
        else if (v.r === 'stage') this.controls.push({ kind: 'end-stage', stage: v.id });
        else if (v.r === 'game') this.controls.push({ kind: 'end-game' });
        else this.err('end takes the turn, a stage or the game.');
        return undefined;
      }
      case 'win':
      case 'lose':
        this.controls.push({ kind: st.k, seats: this.seats(ctx, st.who) });
        return undefined;
      case 'refuse':
        throw new Refused(st.reason ? this.text(ctx, st.reason, 'The reason') : 'A rule refuses it.');
      case 'assign':
        this.assign(ctx, st);
        return undefined;
      case 'call':
        this.eval(ctx, st.call);
        return undefined;
    }
  }

  private moveThing(id: string, to: Place) {
    const w = this.w;
    if (!this.s.things[id]) this.err(`${id} is not in play.`);
    this.fire(
      [{ name: 'move', details: [thingRef(id), nodeRef(this.s.where[id]), nodeRef(to), null] }],
      () => {
        const t = this.s.things[id];
        const from = this.s.where[id];
        const info = nodeOf(w, to);
        if (!info) this.err(`${to} is not a node.`);
        // A rule's move needs no channel (Caleb); what a node's type takes still holds.
        const why = refusedBy(w, to, t);
        if (why) this.err(why);
        const list = (this.s.places[to] ?? []).filter((x) => x !== id);
        const seat = parsePlace(to).seat;
        const owner: [number | null, number | null] | undefined = seat !== null && seat !== t.owner ? [t.owner, seat] : undefined;
        this.apply({ kind: 'move', thing: id, from, to, at: info.holds === 'stack' ? 0 : list.length, how: 'rule', ...(owner ? { owner } : {}), rule: true });
      },
      true,
    );
  }

  private facesOf(id: string): string[] {
    const t = this.s.things[id];
    return this.w.components.get(t.component)?.template.faces.map((f) => f.name) ?? [];
  }

  private flipThing(id: string, face: string | null) {
    const t = this.s.things[id];
    if (!t) this.err(`${id} is not in play.`);
    const faces = this.facesOf(id);
    if (faces.length < 2) this.err(`${valueWords(this.w, thingRef(id))} has only one face.`);
    const to = face ?? faces[(faces.indexOf(t.face) + 1) % faces.length];
    if (!faces.includes(to)) this.err(`${valueWords(this.w, thingRef(id))} has no face called ${to}.`);
    if (to === t.face) return;
    this.fire(
      [{ name: 'flip', details: [thingRef(id), t.face, to] }],
      () => {
        const now = this.s.things[id];
        if (now.face !== to) this.apply({ kind: 'face', thing: id, from: now.face, to, how: 'flip', rule: true });
      },
      true,
    );
  }

  /** How many of the forced picks the rules have used. */
  get forcesUsed(): number {
    return this.forceIndex;
  }

  private nextForce(): Force | null {
    return this.force[this.forceIndex] ?? null;
  }

  private rollThings(ids: string[]) {
    for (const id of ids) if (!this.s.things[id]) this.err(`${id} is not in play.`);
    this.fire(
      [{ name: 'roll', details: [ids.map(thingRef)] }],
      () => {
        for (const id of ids) {
          const faces = this.facesOf(id);
          if (faces.length < 2) this.err(`${valueWords(this.w, thingRef(id))} has only one face, so it cannot be rolled.`);
          const f = this.nextForce();
          let to: string;
          let how: 'roll' | 'forced' = 'roll';
          if (f?.face !== undefined && faces.includes(f.face)) {
            to = f.face;
            how = 'forced';
            this.forceIndex++;
          } else {
            const r = randomIndex(this.s.rng, faces.length);
            this.s = { ...this.s, rng: r.rng };
            to = faces[r.index];
          }
          this.apply({ kind: 'face', thing: id, from: this.s.things[id].face, to, how, rule: true });
        }
      },
      true,
    );
  }

  private shufflePlace(place: Place) {
    this.fire(
      [{ name: 'shuffle', details: [nodeRef(place)] }],
      () => {
        const before = this.s.places[place] ?? [];
        if (before.length < 2) return;
        const r = shuffled(this.s.rng, before);
        this.s = { ...this.s, rng: r.rng };
        let after = r.list;
        // A forced pick puts that thing on top.
        const f = this.nextForce();
        if (f?.thing !== undefined && after.includes(f.thing)) {
          after = [f.thing, ...after.filter((x) => x !== f.thing)];
          this.forceIndex++;
        }
        this.apply({ kind: 'shuffle', place, before, after, rule: true });
      },
      true,
    );
  }

  private countChange(kind: 'add' | 'remove', place: Place, resource: string, amount: number) {
    if (amount === 0) return;
    this.fire(
      [{ name: kind, details: [nodeRef(place), { r: 'resource', id: resource }, amount] }],
      () => {
        const from = countOf(this.s, place, resource);
        const to = kind === 'add' ? from + amount : from - amount;
        const why = outOfLimits(this.w, place, resource, to);
        if (why) this.err(why);
        this.apply({ kind: 'count', place, resource, from, to, rule: true });
      },
      true,
    );
  }

  private ask(ctx: Ctx, st: Stmt & { k: 'ask' }) {
    const who = this.eval(ctx, st.player);
    if (!isRef(who) || who.r !== 'player') this.err('Who is asked is nothing here.');
    const prompt = st.prompt ? this.text(ctx, st.prompt, 'The question') : '';
    const n = this.whole(ctx, st.count, 'How many to choose');
    const options = this.list(ctx, st.options);
    const one = st.count.k === 'num' && st.count.v === 1;
    let picks: number[];
    if (n === 0 || options.length === 0) picks = [];
    else if (options.length <= n) picks = options.map((_, i) => i);
    else {
      const given = this.answers[this.askIndex];
      if (!given) throw new Paused({ seat: who.seat, prompt, count: n, options, where: this.where() }, this.s);
      this.askIndex++;
      if (given.length !== n || new Set(given).size !== n || given.some((i) => !Number.isInteger(i) || i < 0 || i >= options.length)) this.err(`The answer does not choose ${n} of the ${options.length} choices.`);
      picks = given;
      this.log('ask', `${seatName(this.w, who.seat)} answers${prompt ? ` “${prompt}”` : ''}.`, { seat: who.seat });
      // What the rule does after the answer comes after it in the log.
      if (this.entry) this.entry = this.log('rule', this.entry.note);
    }
    ctx.chosen = one ? (picks.length ? options[picks[0]] : null) : picks.map((i) => options[i]);
  }

  private assign(ctx: Ctx, st: Stmt & { k: 'assign' }) {
    const value = this.eval(ctx, st.value);
    const combine = (old: Value): Value => {
      if (st.op === '=') return value;
      if (typeof old !== 'number' || typeof value !== 'number') this.err(`${st.op} works on numbers.`);
      return st.op === '+=' ? old + value : old - value;
    };
    if (st.target.k === 'name') {
      const name = st.target.name;
      for (let i = ctx.vars.length - 1; i >= 0; i--)
        if (ctx.vars[i].has(name)) {
          ctx.vars[i].set(name, combine(ctx.vars[i].get(name)!));
          return;
        }
      ctx.vars[ctx.vars.length - 1].set(name, combine(null));
      return;
    }
    const target = st.target as Expr & { k: 'path' };
    const base = this.eval(ctx, target.of);
    if (!isRef(base)) this.err(`${valueWords(this.w, base)} has no ${target.name} to set.`);
    if (base.r === 'thing' && target.name === 'owner') {
      const t = this.s.things[base.id];
      const to = combine(t.owner === null ? null : playerRef(t.owner));
      if (to !== null && (!isRef(to) || to.r !== 'player')) this.err('An owner is a player, or nothing.');
      const seat = to === null ? null : (to as Ref & { r: 'player' }).seat;
      if (seat !== t.owner) this.apply({ kind: 'owner', thing: base.id, from: t.owner, to: seat, rule: true });
      return;
    }
    if (base.r === 'stage' && target.name === 'order') {
      const to = combine(this.stageOrder(base.id));
      this.setProp(base, 'order', to);
      return;
    }
    const decl = this.propFor(base, target.name);
    if (!decl) this.err(`${valueWords(this.w, base)} has no property ${target.name}.`);
    this.setProp(base, target.name, combine(this.readProp(base, target.name, decl)));
  }

  private setProp(target: Ref, name: string, to: Value) {
    const key = propKey(target, name);
    const from = key in this.s.props ? this.s.props[key] : null;
    if (key in this.s.props && same(from, to)) return;
    this.apply({ kind: 'prop', target, name, from, to, rule: true });
  }

  // -------------------------------------------------------------------------------
  // Properties

  /** The declared properties a value has, with their values now, in the order declared. */
  propertiesOf(v: Ref): { name: string; value: Value }[] {
    const out: { name: string; value: Value }[] = [];
    for (const p of this.prog.propDecls)
      if (!out.some((x) => x.name === p.decl.name) && this.appliesTo(p.on, v)) out.push({ name: p.decl.name, value: this.readProp(v, p.decl.name, p) });
    return out;
  }

  /** The declaration of a property that a value has, if any. */
  private propFor(v: Ref, name: string): { decl: Decl & { k: 'property' }; on: PropInfo['on']; file: SourceFile } | null {
    for (const p of this.prog.propDecls) if (p.decl.name === name && this.appliesTo(p.on, v)) return p;
    return null;
  }

  private appliesTo(on: PropInfo['on'], v: Ref): boolean {
    const env = this.prog.env;
    if (on.k === 'game') return v.r === 'game';
    if (on.k === 'type') {
      const ty = on.ty;
      if (ty.k === 'thing') return v.r === 'thing' && (ty.kind === null || this.kindOf(v.id) === ty.kind);
      return v.r === ty.k;
    }
    const kind = env.ids.get(on.id)?.k;
    switch (kind) {
      case 'template':
        return v.r === 'thing' && this.s.things[v.id]?.template === on.id;
      case 'component':
        return v.r === 'thing' && this.s.things[v.id]?.component === on.id;
      case 'node':
        return v.r === 'node' && parsePlace(v.place).node === on.id;
      case 'node_type':
        return v.r === 'node' && nodeOf(this.w, v.place)?.node.type === on.id;
      case 'stage':
        return v.r === 'stage' && v.id === on.id;
      case 'zone':
        return v.r === 'zone' && v.id === on.id;
      case 'channel_type':
        return v.r === 'channel' && this.w.channels.some((c) => c.channel.id === v.id && c.channel.type === on.id);
      default:
        return false;
    }
  }

  private readProp(v: Ref, name: string, p: { decl: Decl & { k: 'property' } }): Value {
    const key = propKey(v, name);
    if (key in this.s.props) return this.s.props[key];
    const d = p.decl;
    if (d.start) {
      const e = d.start;
      if (e.k === 'num' || e.k === 'text' || e.k === 'bool') return e.v;
      if (e.k === 'unary' && e.e.k === 'num') return -e.e.v;
      if (e.k === 'list') return [];
      return null;
    }
    if (d.type.k === 'list') return [];
    if (d.type.name === 'Number') return 0;
    if (d.type.name === 'Text') return '';
    if (d.type.name === 'YesNo') return false;
    return null;
  }

  private stageOrder(id: string): Value {
    const v = this.s.props[propKey({ r: 'stage', id }, 'order')];
    return v === undefined ? seatsInPlay(this.w, this.s).map(playerRef) : v;
  }

  // -------------------------------------------------------------------------------
  // Expressions

  private kindOf(thing: string): string | null {
    const t = this.s.things[thing];
    return t ? (this.w.components.get(t.component)?.template.kind ?? null) : null;
  }

  isType(v: Value, t: TypeExpr): boolean {
    if (t.k === 'list') return Array.isArray(v) && v.every((x) => this.isType(x, t.of));
    switch (t.name) {
      case 'Number':
        return typeof v === 'number';
      case 'Text':
        return typeof v === 'string';
      case 'YesNo':
        return typeof v === 'boolean';
      case 'Thing':
        return isRef(v) && v.r === 'thing';
      case 'Node':
      case 'Zone':
      case 'Player':
      case 'Stage':
      case 'Channel':
      case 'Turn':
      case 'Resource':
        return isRef(v) && v.r === t.name.toLowerCase();
    }
    const kind = this.prog.env.kindTypes.get(t.name);
    return !!kind && isRef(v) && v.r === 'thing' && this.kindOf(v.id) === kind;
  }

  truth(ctx: Ctx, e: Expr): boolean {
    const v = this.eval(ctx, e);
    if (typeof v !== 'boolean') this.err(`A condition is yes or no; this is ${valueWords(this.w, v)}.`);
    return v;
  }

  private num(ctx: Ctx, e: Expr, what: string): number {
    const v = this.eval(ctx, e);
    if (typeof v !== 'number') this.err(`${what} is a number; this is ${valueWords(this.w, v)}.`);
    return v;
  }

  private whole(ctx: Ctx, e: Expr, what: string): number {
    const n = this.num(ctx, e, what);
    if (!Number.isInteger(n) || n < 0) this.err(`${what} is a whole number, 0 or more; this is ${n}.`);
    return n;
  }

  private text(ctx: Ctx, e: Expr, what: string): string {
    const v = this.eval(ctx, e);
    if (typeof v !== 'string') this.err(`${what} is text; this is ${valueWords(this.w, v)}.`);
    return v;
  }

  private list(ctx: Ctx, e: Expr): Value[] {
    const v = this.eval(ctx, e);
    if (!Array.isArray(v)) this.err(`This is ${valueWords(this.w, v)}, not a list.`);
    return v;
  }

  /** A thing or a list of things, as their IDs. */
  private things(ctx: Ctx, e: Expr): string[] {
    const v = this.eval(ctx, e);
    const items = Array.isArray(v) ? v : [v];
    return items.map((x) => {
      if (!isRef(x) || x.r !== 'thing') this.err(x === null ? 'This is nothing, not a thing.' : `${valueWords(this.w, x)} is not a thing.`);
      if (!this.s.things[x.id]) this.err(`${x.id} is not in play.`);
      return x.id;
    });
  }

  private place(ctx: Ctx, e: Expr, what: string): Place {
    const v = this.eval(ctx, e);
    if (!isRef(v) || v.r !== 'node') this.err(`${what} is a node; this is ${valueWords(this.w, v)}.`);
    return v.place;
  }

  private seats(ctx: Ctx, e: Expr): number[] {
    const v = this.eval(ctx, e);
    const items = Array.isArray(v) ? v : [v];
    return items.map((x) => {
      if (!isRef(x) || x.r !== 'player') this.err(`${valueWords(this.w, x)} is not a player.`);
      return x.seat;
    });
  }

  private builtin(ctx: Ctx, name: string): Value {
    switch (name) {
      case 'players':
        return seatsInPlay(this.w, this.s).map(playerRef);
      case 'actor':
        return ctx.actor === null ? null : playerRef(ctx.actor);
      case 'turn':
        return this.s.time.length > 1 ? turnRef(this.w, this.s) : null;
      case 'game':
        return { r: 'game' };
    }
    return null;
  }

  eval(ctx: Ctx, e: Expr): Value {
    switch (e.k) {
      case 'num':
      case 'text':
      case 'bool':
        return e.v;
      case 'nothing':
        return null;
      case 'it':
        if (!ctx.its.length) this.err('it is only inside where.');
        return ctx.its[ctx.its.length - 1];
      case 'self':
        return ctx.self;
      case 'chosen':
        if (ctx.chosen === undefined) this.err('No ask has been answered here yet.');
        return ctx.chosen;
      case 'name': {
        for (let i = ctx.vars.length - 1; i >= 0; i--) if (ctx.vars[i].has(e.name)) return ctx.vars[i].get(e.name)!;
        if (BUILTIN_VALUES[e.name]) return this.builtin(ctx, e.name);
        this.here = { file: ctx.file, at: e.from };
        return this.err(`${e.name} has no value here.`);
      }
      case 'path':
        return this.path(ctx, e);
      case 'call':
        return this.call(ctx, e);
      case 'list':
        return e.items.map((x) => this.eval(ctx, x));
      case 'unary':
        if (e.op === '-') return -this.num(ctx, e.e, 'A minus sign goes before a number; it');
        return !this.truth(ctx, e.e);
      case 'binary':
        return this.binary(ctx, e);
      case 'is':
        return this.isType(this.eval(ctx, e.e), e.type);
      case 'where': {
        const list = this.list(ctx, e.list);
        const out: Value[] = [];
        for (const item of list) {
          this.tick();
          ctx.its.push(item);
          try {
            if (this.truth(ctx, e.cond)) out.push(item);
          } finally {
            ctx.its.pop();
          }
        }
        return out;
      }
    }
  }

  private binary(ctx: Ctx, e: Expr & { k: 'binary' }): Value {
    if (e.op === 'and') return this.truth(ctx, e.l) && this.truth(ctx, e.r);
    if (e.op === 'or') return this.truth(ctx, e.l) || this.truth(ctx, e.r);
    const l = this.eval(ctx, e.l);
    const r = this.eval(ctx, e.r);
    const nums = () => {
      if (typeof l !== 'number' || typeof r !== 'number') this.err(`${e.op} works on numbers; here it has ${valueWords(this.w, l)} and ${valueWords(this.w, r)}.`);
      return [l, r] as const;
    };
    switch (e.op) {
      case '==':
        return same(l, r);
      case '!=':
        return !same(l, r);
      case '<':
        return nums()[0] < nums()[1];
      case '<=':
        return nums()[0] <= nums()[1];
      case '>':
        return nums()[0] > nums()[1];
      case '>=':
        return nums()[0] >= nums()[1];
      case 'in':
        if (!Array.isArray(r)) this.err('in looks in a list.');
        return r.some((x) => same(x, l));
      case '+':
        if (typeof l === 'string' || typeof r === 'string') return valueWords(this.w, l) + valueWords(this.w, r);
        return nums()[0] + nums()[1];
      case '-':
        return nums()[0] - nums()[1];
      case '*':
        return nums()[0] * nums()[1];
      case '/': {
        const [a, b] = nums();
        if (b === 0) this.err('This divides by zero.');
        return a / b;
      }
    }
  }

  private idValue(id: string): Value {
    const ty = this.prog.env.ids.get(id);
    if (!ty) return this.err(`There is no ${id}.`);
    switch (ty.k) {
      case 'node':
        return nodeRef(id);
      case 'zone':
        return { r: 'zone', id, seat: null };
      case 'channel':
        return { r: 'channel', id };
      case 'stage':
        return { r: 'stage', id };
      case 'resource':
        return { r: 'resource', id };
      default:
        return { r: 'id', id };
    }
  }

  private path(ctx: Ctx, e: Expr & { k: 'path' }): Value {
    const env = this.prog.env;
    if (e.of.k === 'name' && !ctx.vars.some((m) => m.has((e.of as { name: string }).name)) && !BUILTIN_VALUES[e.of.name] && env.idKinds.has(e.of.name)) return this.idValue(`${e.of.name}.${e.name}`);
    const base = this.eval(ctx, e.of);
    this.here = { file: ctx.file, at: e.nameSpan.from };
    return this.member(base, e.name);
  }

  /** A member of a value: built in, a resource count, a seat's own node, a declared property or a field (the order the checker looks them up in). */
  member(base: Value, name: string): Value {
    const w = this.w;
    const s = this.s;
    const env = this.prog.env;
    if (base === null) this.err(`This is nothing, so it has no ${name}.`);
    if (!isRef(base)) this.err(`${valueWords(w, base)} has no ${name}.`);
    switch (base.r) {
      case 'thing': {
        const t = s.things[base.id];
        if (!t) this.err(`${base.id} is not in play.`);
        const c = w.components.get(t.component);
        switch (name) {
          case 'node':
            return nodeRef(s.where[t.id]);
          case 'owner':
            return t.owner === null ? null : playerRef(t.owner);
          case 'face':
            return t.face;
          case 'faces':
            return this.facesOf(t.id);
          case 'name':
            return c?.component.name ?? t.component;
          case 'component':
            return { r: 'id', id: t.component };
          case 'template':
            return { r: 'id', id: t.template };
          case 'tags':
            return [...(c?.component.tags ?? [])];
        }
        break;
      }
      case 'node': {
        const info = nodeOf(w, base.place);
        if (!info) this.err(`${base.place} is not a node.`);
        const seat = parsePlace(base.place).seat;
        switch (name) {
          case 'things':
            return (s.places[base.place] ?? []).map(thingRef);
          case 'zone':
            return { r: 'zone', id: info.zone.id, seat };
          case 'type':
            return info.node.type ? { r: 'id', id: info.node.type } : null;
          case 'holds':
            return info.holds;
          case 'owner':
            return seat === null ? null : playerRef(seat);
          case 'name':
            return info.node.name || info.node.id;
        }
        if (env.resources.has(name)) return countOf(s, base.place, env.resources.get(name)!);
        break;
      }
      case 'zone': {
        const z = w.doc.zones.find((x) => x.id === base.id);
        if (!z) this.err(`${base.id} is not in the game.`);
        if (name === 'name') return z.name;
        if (name === 'nodes') return z.nodes.flatMap((n) => (z.perSeat && base.seat !== null ? [placeOf(n.id, base.seat)] : placesOf(w, n.id))).map(nodeRef);
        break;
      }
      case 'player':
        if (name === 'name') return seatName(w, base.seat);
        if (name === 'number') return base.seat;
        if (name === 'out') return s.out.includes(base.seat);
        if (env.seatNodes.has(name)) return nodeRef(placeOf(env.seatNodes.get(name)!, base.seat));
        break;
      case 'stage':
        if (name === 'name') return w.stages.get(base.id)?.stage.name ?? base.id;
        if (name === 'runs') return s.starts[base.id] ?? 0;
        if (name === 'order') return this.stageOrder(base.id);
        break;
      case 'turn': {
        if (name === 'player') return base.seat === null ? null : playerRef(base.seat);
        if (name === 'stage') return base.stage ? { r: 'stage', id: base.stage } : null;
        if (name === 'actions') {
          const f = s.time[base.depth];
          return f && turnKey(w, { ...s, time: s.time.slice(0, base.depth + 1) }) === base.key ? f.actions : 0;
        }
        break;
      }
      case 'channel':
        if (name === 'type') return w.channels.find((c) => c.channel.id === base.id)?.channel.type ? { r: 'id', id: w.channels.find((c) => c.channel.id === base.id)!.channel.type! } : null;
        break;
      case 'id': {
        const kind = env.ids.get(base.id)?.k;
        if (name === 'name') return valueWords(w, base);
        if (name === 'things' && kind === 'template')
          return Object.values(s.things)
            .filter((t) => t.template === base.id)
            .map((t) => thingRef(t.id));
        if (name === 'things' && kind === 'component')
          return Object.values(s.things)
            .filter((t) => t.component === base.id)
            .map((t) => thingRef(t.id));
        if (name === 'nodes' && kind === 'node_type') return [...w.nodes.values()].filter((n) => n.node.type === base.id).flatMap((n) => placesOf(w, n.node.id).map(nodeRef));
        break;
      }
      case 'resource':
        if (name === 'name') return valueWords(w, base);
        break;
      case 'game':
        break;
    }
    const decl = this.propFor(base, name);
    if (decl) return this.readProp(base, name, decl);
    if (base.r === 'thing') {
      const t = s.things[base.id];
      const c = w.components.get(t.component);
      const field = c?.template.fields.find((f) => f.key === name);
      if (c && field) {
        const raw = c.component.values[name] ?? '';
        if (field.type !== 'number') return raw;
        if (raw.trim() === '') return 0;
        const n = Number(raw);
        if (!Number.isFinite(n)) this.err(`${c.component.name || c.component.id}’s ${name} is “${raw}”, which is not a number.`);
        return n;
      }
    }
    return this.err(`${valueWords(w, base)} has no ${name}.`);
  }

  private call(ctx: Ctx, e: Expr & { k: 'call' }): Value {
    const args = e.args.map((a) => this.eval(ctx, a));
    this.here = { file: ctx.file, at: e.from };
    const def = this.prog.defines.get(e.name);
    if (def) return this.callDefine(ctx, def, args);
    switch (e.name) {
      case 'count': {
        if (!Array.isArray(args[0])) this.err('count takes a list.');
        return args[0].length;
      }
      case 'total': {
        if (!Array.isArray(args[0])) this.err('total takes a list.');
        let sum = 0;
        for (const x of args[0]) {
          if (typeof x === 'number') sum += x;
          else if (isRef(x) && x.r === 'thing') {
            const face = this.s.things[x.id]?.face ?? '';
            const n = Number(face);
            if (face.trim() === '' || !Number.isFinite(n)) this.err(`${valueWords(this.w, x)} shows ${face || 'no face'}, which is not a number.`);
            sum += n;
          } else this.err(`total adds numbers, or dice; this has ${valueWords(this.w, x)}.`);
        }
        return sum;
      }
      case 'floor': {
        if (typeof args[0] !== 'number') this.err('floor takes a number.');
        return Math.floor(args[0]);
      }
      case 'max':
      case 'min': {
        const list = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
        if (list.length === 0) this.err(`${e.name} of an empty list has no value.`);
        if (list.some((x) => typeof x !== 'number')) this.err(`${e.name} takes numbers.`);
        return e.name === 'max' ? Math.max(...(list as number[])) : Math.min(...(list as number[]));
      }
      case 'top': {
        const v = args[0];
        if (!isRef(v) || v.r !== 'node') this.err('top takes a node.');
        const id = this.s.places[v.place]?.[0];
        return id ? thingRef(id) : null;
      }
      case 'random': {
        const list = args[0];
        if (!Array.isArray(list)) this.err('random takes a list.');
        if (list.length === 0) return null;
        const f = this.nextForce();
        if (f?.thing !== undefined) {
          const forced = list.find((x) => isRef(x) && x.r === 'thing' && x.id === f.thing);
          if (forced !== undefined) {
            this.forceIndex++;
            return forced;
          }
        }
        const r = randomIndex(this.s.rng, list.length);
        this.s = { ...this.s, rng: r.rng };
        return list[r.index];
      }
    }
    return this.err(`There is no function called ${e.name}.`);
  }

  /** A define runs, as an event under its own name: rules can answer it, and a before rule can refuse it (it then gives back nothing). */
  private callDefine(ctx: Ctx, info: DefineInfo, args: Value[]): Value {
    const vars = new Map<string, Value>(info.decl.params.map((p, i) => [p.name, args[i] ?? null]));
    let result: Value = null;
    const self = info.file === ctx.file ? ctx.self : null;
    const refused = this.fire(
      [{ name: info.decl.name, details: args }],
      () => {
        const r = this.block({ file: info.file, vars: [vars], self, actor: ctx.actor, chosen: undefined, its: [] }, info.decl.body);
        if (r) result = r.value;
      },
      true,
    );
    return refused === null ? result : null;
  }
}
