import type { Decl, Expr, HeadParam, Span, Stmt, TypeExpr } from './ast';
import { kindName, memberOf, namedType, type Env, type PropInfo } from './env';
import { BUILTIN_VALUES, EVENTS, FUNCTIONS, LIBRARY_PATH } from './library';
import type { DefineInfo, Program, SourceFile } from './program';
import type { Problem } from './tokens';
import { comparable, describeTy, fits, join, T, type Ty } from './types';

/**
 * The type checker (SPEC: the editor checks types and flags errors as you type). It also
 * enforces the naming rule (SPEC: types are capitalized; everything else is lowercase with
 * underscores) and finds names that mean nothing. It reports; it never changes the rules.
 */

const LOWER = /^[a-z][a-z0-9_]*$/;

function cap(s: string): string {
  return s[0].toUpperCase() + s.slice(1);
}

export function isLowerName(name: string): boolean {
  return LOWER.test(name);
}

interface Local {
  ty: Ty;
  at: number;
}

/** What a rule's event offers: its details with their types, and whether it can be refused. */
export function eventDetails(prog: Program, file: SourceFile | null, event: string): { details: { name: string; ty: Ty }[]; refusable: boolean; doc: string } | null {
  const builtin = EVENTS[event];
  if (builtin) return builtin;
  const def = prog.defines.get(event);
  if (def) return { details: def.decl.params.map((p, i) => ({ name: p.name, ty: def.params[i] })), refusable: true, doc: `The define ${event} runs.` };
  const actions = prog.actions.filter((a) => a.decl.name === event);
  if (actions.length) {
    const owned = actions.find((a) => a.file.owner);
    const self = owned?.file.owner?.self ?? null;
    const details = self && actions.every((a) => a.file.owner) ? [{ name: 'self', ty: self }, { name: 'player', ty: T.player }] : [{ name: 'player', ty: T.player }];
    return { details, refusable: true, doc: `A player takes the action ${event}.` };
  }
  void file;
  return null;
}

class Checker {
  scopes: Map<string, Local>[] = [];
  it: Ty[] = [];
  chosen: Ty | null = null;
  /** The event of the before rule being checked, for refuse. */
  before: string | null = null;
  returns: Ty[] | null = null;
  names: { name: string; ty: Ty; at: number }[] = [];
  readonly kn: (kind: string) => string;

  constructor(
    readonly prog: Program,
    readonly file: SourceFile,
    readonly problems: Problem[],
  ) {
    this.kn = kindName(prog.env);
  }

  get env(): Env {
    return this.prog.env;
  }

  err(span: Span, message: string) {
    this.problems.push({ from: span.from, to: Math.max(span.to, span.from + 1), message, severity: 'error' });
  }
  warn(span: Span, message: string) {
    this.problems.push({ from: span.from, to: Math.max(span.to, span.from + 1), message, severity: 'warning' });
  }
  d(t: Ty): string {
    return describeTy(t, this.kn);
  }

  lookup(name: string): Local | null {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const v = this.scopes[i].get(name);
      if (v) return v;
    }
    return null;
  }
  declare(name: string, ty: Ty, span: Span) {
    this.scopes[this.scopes.length - 1].set(name, { ty, at: span.from });
    this.names.push({ name, ty, at: span.from });
  }

  /** Whether a name can be given to something new, with why not. */
  nameProblem(name: string): string | null {
    if (!isLowerName(name)) return `${name}: names are lowercase, with underscores between words (SPEC: naming).`;
    if (BUILTIN_VALUES[name]) return `${name} is a built-in name (${BUILTIN_VALUES[name].doc.toLowerCase().replace(/\.$/, '')}); choose another.`;
    if (this.env.idKinds.has(name)) return `${name} starts IDs (${name}.something), so it cannot name anything else.`;
    return null;
  }

  type(t: TypeExpr): Ty {
    if (t.k === 'list') return T.list(this.type(t.of));
    if (t.name === 'List') {
      this.err(t, 'Write List of and what it holds: List of Card.');
      return T.any;
    }
    const ty = namedType(this.env, t.name);
    if (!ty) {
      this.err(t, `There is no type called ${t.name}. Types: Number, Text, YesNo, Thing, ${[...this.env.kindTypes.keys()].join(', ')}, Node, Zone, Player, Stage, Channel, Turn, Resource, List of ….`);
      return T.any;
    }
    return ty;
  }

  // -------------------------------------------------------------------------------
  // Declarations

  decl(d: Decl) {
    this.scopes = [new Map()];
    this.names = [];
    this.it = [];
    this.chosen = null;
    this.before = null;
    this.returns = null;
    switch (d.k) {
      case 'rule':
        this.rule(d);
        break;
      case 'action':
        if (d.cond) this.cond(d.cond);
        this.block(d.body);
        break;
      case 'define':
        for (const p of d.params) {
          const why = this.nameProblem(p.name);
          if (why) this.err(p.span, why);
          this.declare(p.name, this.type(p.type), p.span);
        }
        this.returns = [];
        this.block(d.body);
        break;
      case 'property':
        break;
    }
    this.file.locals.push({ decl: d, names: this.names });
  }

  rule(d: Decl & { k: 'rule' }) {
    const ev = eventDetails(this.prog, this.file, d.event);
    if (!ev) {
      this.err(d.eventSpan, `There is no event called ${d.event}. Rules answer move, flip, roll, shuffle, add, remove, pass, start, end, win, lose, an action or a define.`);
      this.block(d.body);
      return;
    }
    if (d.params.length > ev.details.length) this.err(d.params[ev.details.length], `${d.event} has ${ev.details.length} ${ev.details.length === 1 ? 'detail' : 'details'}: ${ev.details.map((x) => x.name).join(', ')}.`);
    d.params.forEach((p, i) => {
      const detail = ev.details[i];
      if (detail) this.headParam(p, detail.ty, d.event);
    });
    if ((d.event === 'start' || d.event === 'end') && (d.params.length === 0 || (d.params[0].name && !d.params[0].type && !BUILTIN_VALUES[d.params[0].name])))
      this.err(d.params[0] ?? d.eventSpan, `Say which ${d.event}: ${d.event}(t: Turn), ${d.event}(s: Stage), ${d.event}(stage.round) or ${d.event}(game).`);
    if (d.cond) this.cond(d.cond);
    if (d.when === 'before') this.before = d.event;
    this.block(d.body);
  }

  headParam(p: HeadParam, detail: Ty, event: string) {
    if (p.name && BUILTIN_VALUES[p.name]) {
      // start(game): a built-in name is a value to match.
      const ty = BUILTIN_VALUES[p.name].ty;
      if (!comparable(ty, detail)) this.err(p, `${p.name} is ${this.d(ty)}, but this detail of ${event} is ${this.d(detail)}.`);
      return;
    }
    if (p.name) {
      const why = this.nameProblem(p.name);
      if (why) this.err(p, why);
      let ty = detail;
      if (p.type) {
        const want = this.type(p.type);
        if (want.k !== 'any' && !fits(want, detail) && !(want.k === 'thing' && detail.k === 'list')) {
          this.err(p.type, `This detail of ${event} is ${this.d(detail)}; it cannot be ${this.d(want)}.`);
        } else ty = want;
      }
      this.declare(p.name, ty, p);
      return;
    }
    if (p.match) {
      const ty = this.expr(p.match);
      if (!comparable(ty, detail)) this.err(p, `This is ${this.d(ty)}, but this detail of ${event} is ${this.d(detail)}.`);
    }
  }

  cond(e: Expr) {
    const ty = this.expr(e);
    if (!fits(ty, T.yesno)) this.err(e, `A condition is yes or no; this is ${this.d(ty)}.`);
  }

  // -------------------------------------------------------------------------------
  // Statements

  block(list: Stmt[], narrow?: { name: string; ty: Ty }) {
    this.scopes.push(new Map());
    if (narrow) {
      const v = this.lookup(narrow.name);
      if (v) this.scopes[this.scopes.length - 1].set(narrow.name, { ty: narrow.ty, at: v.at });
    }
    for (const s of list) this.stmt(s);
    this.scopes.pop();
  }

  want(e: Expr, want: Ty, what: string): Ty {
    const ty = this.expr(e);
    if (!fits(ty, want)) this.err(e, `${what} is ${this.d(want)}; this is ${this.d(ty)}.`);
    return ty;
  }

  things(e: Expr, what: string) {
    const ty = this.expr(e);
    if (!(fits(ty, T.thing) || fits(ty, T.list(T.thing))) || ty.k === 'nothing') this.err(e, `${what} is a thing or a list of things; this is ${this.d(ty)}.`);
  }

  stmt(s: Stmt) {
    switch (s.k) {
      case 'if':
        for (const b of s.branches) {
          this.cond(b.cond);
          const narrow = b.cond.k === 'is' && b.cond.e.k === 'name' ? { name: b.cond.e.name, ty: this.type(b.cond.type) } : undefined;
          this.block(b.body, narrow);
        }
        if (s.otherwise) this.block(s.otherwise);
        return;
      case 'for': {
        const ty = this.expr(s.list);
        if (ty.k !== 'list' && ty.k !== 'any') this.err(s.list, `for each goes through a list; this is ${this.d(ty)}.`);
        this.scopes.push(new Map());
        const why = this.nameProblem(s.name);
        if (why) this.err(s.nameSpan, why);
        else if (this.lookup(s.name)) this.err(s.nameSpan, `${s.name} is already in use here; choose another name.`);
        this.declare(s.name, ty.k === 'list' ? ty.of : T.any, s.nameSpan);
        for (const x of s.body) this.stmt(x);
        this.scopes.pop();
        return;
      }
      case 'repeat':
        this.want(s.count, T.number, 'How many times');
        this.block(s.body);
        return;
      case 'while':
        this.cond(s.cond);
        this.block(s.body);
        return;
      case 'return':
        if (s.value) {
          const ty = this.expr(s.value);
          if (this.returns) this.returns.push(ty);
          else this.err(s, 'Only a define gives back a value; a rule or an action just returns.');
        }
        return;
      case 'move':
        this.things(s.what, 'What moves');
        this.want(s.dest, T.node, 'Where it goes');
        return;
      case 'flip':
        this.things(s.what, 'What flips');
        if (s.face) this.want(s.face, T.text, 'The face');
        return;
      case 'roll':
        this.things(s.what, 'What rolls');
        return;
      case 'shuffle':
        this.want(s.what, T.node, 'What is shuffled');
        return;
      case 'add':
      case 'remove':
        this.want(s.amount, T.number, 'How many');
        this.want(s.resource, T.resource, 'The resource');
        this.want(s.node, T.node, s.k === 'add' ? 'Where it is added' : 'Where it is removed from');
        return;
      case 'note':
        this.expr(s.text);
        return;
      case 'ask': {
        this.want(s.player, T.player, 'Who is asked');
        if (s.prompt) this.want(s.prompt, T.text, 'The question');
        this.want(s.count, T.number, 'How many to choose');
        const from = this.expr(s.options);
        if (from.k !== 'list' && from.k !== 'any') this.err(s.options, `The choice is from a list; this is ${this.d(from)}.`);
        const item = from.k === 'list' ? from.of : T.any;
        this.chosen = s.count.k === 'num' && s.count.v === 1 ? item : T.list(item);
        return;
      }
      case 'pass':
        return;
      case 'end': {
        const ty = this.expr(s.what);
        if (!(ty.k === 'turn' || ty.k === 'stage' || ty.k === 'game' || ty.k === 'any')) this.err(s.what, `end takes the turn, a stage or the game (end turn, end stage.round, end game); this is ${this.d(ty)}.`);
        return;
      }
      case 'win':
      case 'lose': {
        const ty = this.expr(s.who);
        if (!(fits(ty, T.player) || fits(ty, T.list(T.player))) || ty.k === 'nothing') this.err(s.who, `${s.k} takes a player or a list of players; this is ${this.d(ty)}.`);
        return;
      }
      case 'refuse':
        if (this.before === null) this.err(s, 'refuse belongs in a before rule: only an event that has not yet happened can be refused.');
        else if (this.before && !(EVENTS[this.before]?.refusable ?? true)) this.err(s, `${this.before} cannot be refused.`);
        if (s.reason) this.want(s.reason, T.text, 'The reason');
        return;
      case 'assign':
        this.assign(s);
        return;
      case 'call':
        this.expr(s.call);
        return;
    }
  }

  assign(s: Stmt & { k: 'assign' }) {
    const value = this.expr(s.value);
    if (s.target.k === 'name') {
      const name = s.target.name;
      const v = this.lookup(name);
      if (!v) {
        if (s.op !== '=') {
          this.err(s.target, `${name} has no value yet, so it cannot be raised or lowered.`);
          return;
        }
        const why = this.nameProblem(name);
        if (why) {
          this.err(s.target, why);
          return;
        }
        if (this.prog.defines.has(name) || FUNCTIONS[name]) this.warn(s.target, `${name} is also the name of a function; this hides it here.`);
        this.declare(name, value.k === 'nothing' ? T.any : value, s.target);
        return;
      }
      this.setInto(s, v.ty, value);
      return;
    }
    const target = s.target as Expr & { k: 'path' };
    const base = this.expr(target.of);
    const m = memberOf(this.env, this.prog.props, base, target.name);
    if (!m) {
      this.err(target.nameSpan, `${cap(this.d(base))} has no ${target.name}${this.hint(base, target.name)}.`);
      return;
    }
    if (m.ref) this.file.refs.push({ ...target.nameSpan, id: m.ref });
    if (!m.settable) {
      this.err(target, m.how === 'resource' ? `Counts change by add and remove: add 1 resource.${target.name} to …` : m.how === 'field' ? `${target.name} is a field from the data table, so rules read it but cannot change it. Declare a property to keep state.` : `${target.name} cannot be set by rules.`);
      return;
    }
    this.setInto(s, m.ty, value);
  }

  setInto(s: Stmt & { k: 'assign' }, ty: Ty, value: Ty) {
    if (s.op !== '=') {
      if (!fits(ty, T.number)) this.err(s, `${s.op} works on numbers; this is ${this.d(ty)}.`);
      if (!fits(value, T.number)) this.err(s.value, `${s.op} takes a number; this is ${this.d(value)}.`);
      return;
    }
    if (!fits(value, ty)) this.err(s.value, `This holds ${this.d(ty)}; the value is ${this.d(value)}.`);
  }

  hint(base: Ty, name: string): string {
    if (base.k === 'node' && this.env.seatNodes.has(name)) return ` (${name} is a seat’s own node: write p.${name} for a player p)`;
    if (base.k === 'player' && this.env.resources.has(name)) return ` (a count is on a node: p.some_node.${name})`;
    return '';
  }

  // -------------------------------------------------------------------------------
  // Expressions

  expr(e: Expr): Ty {
    switch (e.k) {
      case 'num':
        return T.number;
      case 'text':
        return T.text;
      case 'bool':
        return T.yesno;
      case 'nothing':
        return T.nothing;
      case 'it':
        if (!this.it.length) {
          this.err(e, 'it is the item being looked at inside where: p.hand where it.cost <= 3.');
          return T.any;
        }
        return this.it[this.it.length - 1];
      case 'self':
        if (!this.file.owner) {
          if (this.file.misplaced) return T.any;
          this.err(e, 'self is for rules written on a stage, a type, a template or a component; these are the game’s own rules.');
          return T.any;
        }
        return this.file.owner.self;
      case 'chosen':
        if (!this.chosen) {
          this.err(e, 'chosen is what an ask got, and no ask comes before it here.');
          return T.any;
        }
        return this.chosen;
      case 'name': {
        const v = this.lookup(e.name);
        if (v) return v.ty;
        const b = BUILTIN_VALUES[e.name];
        if (b) return b.ty;
        if (this.env.idKinds.has(e.name)) {
          this.err(e, `${e.name} starts an ID; write the whole of it: ${e.name}.something.`);
          return T.any;
        }
        if (this.prog.defines.has(e.name) || FUNCTIONS[e.name]) {
          this.err(e, `${e.name} is a function: call it with its details in brackets, ${e.name}(…).`);
          return T.any;
        }
        this.err(e, `${e.name} has no value here.`);
        return T.any;
      }
      case 'path':
        return this.path(e);
      case 'call':
        return this.call(e);
      case 'list': {
        let ty: Ty = T.any;
        let mixed = false;
        for (const item of e.items) {
          const t = this.expr(item);
          const j = join(ty, t);
          if (j) ty = j;
          else mixed = true;
        }
        if (mixed) this.err(e, 'A list holds one type of value.');
        return T.list(ty);
      }
      case 'unary': {
        if (e.op === '-') return this.want(e.e, T.number, 'A minus sign goes before a number') && T.number;
        this.cond(e.e);
        return T.yesno;
      }
      case 'binary':
        return this.binary(e);
      case 'is': {
        const ty = this.expr(e.e);
        const want = this.type(e.type);
        if (ty.k !== 'any' && want.k !== 'any' && !fits(want, ty) && !(ty.k === 'moment' && ['turn', 'stage', 'game'].includes(want.k))) this.err(e, `This is ${this.d(ty)}, so it is never ${this.d(want)}.`);
        return T.yesno;
      }
      case 'where': {
        const list = this.expr(e.list);
        if (list.k !== 'list' && list.k !== 'any') this.err(e.list, `where looks through a list; this is ${this.d(list)}.`);
        const item = list.k === 'list' ? list.of : T.any;
        this.it.push(item);
        this.cond(e.cond);
        this.it.pop();
        // where it is Card keeps cards: a list of cards.
        if (e.cond.k === 'is' && e.cond.e.k === 'it') {
          const narrowed = namedType(this.env, e.cond.type.k === 'named' ? e.cond.type.name : '');
          if (narrowed) return T.list(narrowed);
        }
        return T.list(item);
      }
    }
  }

  path(e: Expr & { k: 'path' }): Ty {
    // An ID: node.discard, card.harbour, stage.round.
    if (e.of.k === 'name' && !this.lookup(e.of.name) && !BUILTIN_VALUES[e.of.name] && this.env.idKinds.has(e.of.name)) {
      const id = `${e.of.name}.${e.name}`;
      const ty = this.env.ids.get(id);
      if (!ty) {
        this.err(e, `There is no ${id}.`);
        return T.any;
      }
      if (this.env.perSeat.has(id)) {
        this.err(e, `${id} is in a per-seat zone, so each seat has its own: write p.${e.name} for a player p.`);
        return T.node;
      }
      return ty;
    }
    const base = this.expr(e.of);
    if (base.k === 'nothing') {
      this.err(e, 'nothing has no properties.');
      return T.any;
    }
    if (base.k === 'list') {
      this.err(e.nameSpan, `A list has no ${e.name}; use a function such as count(…) or total(…), or for each.`);
      return T.any;
    }
    const m = memberOf(this.env, this.prog.props, base, e.name);
    if (!m) {
      this.err(e.nameSpan, `${cap(this.d(base))} has no ${e.name}${this.hint(base, e.name)}.`);
      return T.any;
    }
    if (m.ref) this.file.refs.push({ ...e.nameSpan, id: m.ref });
    return m.ty;
  }

  call(e: Expr & { k: 'call' }): Ty {
    const args = e.args.map((a) => this.expr(a));
    const def = this.prog.defines.get(e.name);
    if (def) {
      if (args.length !== def.params.length) {
        this.err(e, `${e.name} takes ${def.params.length} ${def.params.length === 1 ? 'detail' : 'details'}: ${def.decl.params.map((p) => p.name).join(', ')}.`);
        return def.returns ?? T.any;
      }
      args.forEach((a, i) => {
        if (!fits(a, def.params[i])) this.err(e.args[i], `${def.decl.params[i].name} is ${this.d(def.params[i])}; this is ${this.d(a)}.`);
      });
      return def.returns ?? T.nothing;
    }
    const fn = FUNCTIONS[e.name];
    if (fn) {
      const r = fn.check(args);
      if (typeof r === 'string') {
        this.err(e, r);
        return T.any;
      }
      return r;
    }
    this.err(e.nameSpan, `There is no function or define called ${e.name}.`);
    return T.any;
  }

  binary(e: Expr & { k: 'binary' }): Ty {
    const l = this.expr(e.l);
    const r = this.expr(e.r);
    switch (e.op) {
      case 'and':
      case 'or':
        if (!fits(l, T.yesno)) this.err(e.l, `${e.op} joins yes-or-no conditions; this is ${this.d(l)}.`);
        if (!fits(r, T.yesno)) this.err(e.r, `${e.op} joins yes-or-no conditions; this is ${this.d(r)}.`);
        return T.yesno;
      case '==':
      case '!=':
        if (!comparable(l, r)) {
          const hint = l.k === 'thing' && r.k === 'component' ? ' Compare its component: t.component == card.harbour.' : l.k === 'thing' && r.k === 'template' ? ' Compare its template: t.template == template.market.' : '';
          this.err(e, `${cap(this.d(l))} is never ${this.d(r)}.${hint}`);
        }
        return T.yesno;
      case '<':
      case '<=':
      case '>':
      case '>=':
        if (!fits(l, T.number)) this.err(e.l, `${e.op} compares numbers; this is ${this.d(l)}.`);
        if (!fits(r, T.number)) this.err(e.r, `${e.op} compares numbers; this is ${this.d(r)}.`);
        return T.yesno;
      case 'in':
        if (r.k !== 'list' && r.k !== 'any') this.err(e.r, `in looks in a list; this is ${this.d(r)}.`);
        else if (r.k === 'list' && !comparable(l, r.of)) this.err(e, `${cap(this.d(l))} is never in ${this.d(r)}.`);
        return T.yesno;
      case '+':
        if (l.k === 'text' || r.k === 'text') return T.text;
        if (!fits(l, T.number)) this.err(e.l, `+ adds numbers, or joins text; this is ${this.d(l)}.`);
        if (!fits(r, T.number)) this.err(e.r, `+ adds numbers, or joins text; this is ${this.d(r)}.`);
        return T.number;
      default:
        if (!fits(l, T.number)) this.err(e.l, `${e.op} works on numbers; this is ${this.d(l)}.`);
        if (!fits(r, T.number)) this.err(e.r, `${e.op} works on numbers; this is ${this.d(r)}.`);
        return T.number;
    }
  }
}

// ---------------------------------------------------------------------------------
// The whole program

function constant(e: Expr): boolean {
  return e.k === 'num' || e.k === 'text' || e.k === 'bool' || e.k === 'nothing' || (e.k === 'list' && e.items.length === 0) || (e.k === 'unary' && e.op === '-' && e.e.k === 'num');
}

function propTarget(c: Checker, d: Decl & { k: 'property' }): PropInfo['on'] | null {
  const t = d.target;
  switch (t.k) {
    case 'game':
      return { k: 'game' };
    case 'self':
      if (!c.file.owner) {
        if (!c.file.misplaced) c.err(t, 'self is for rules written on a stage, a type, a template or a component.');
        return null;
      }
      return { k: 'id', id: c.file.owner.id };
    case 'id': {
      const ty = c.env.ids.get(t.id);
      if (!ty) {
        c.err(t, `There is no ${t.id}.`);
        return null;
      }
      if (!['template', 'component', 'node', 'node_type', 'stage', 'zone', 'channel_type'].includes(ty.k)) {
        c.err(t, `Properties go on things, nodes, zones, players, stages, channels or the game; ${t.id} is ${c.d(ty)}.`);
        return null;
      }
      return { k: 'id', id: t.id };
    }
    case 'type': {
      const ty = namedType(c.env, t.name);
      if (!ty) {
        c.err(t, `There is no type called ${t.name}.`);
        return null;
      }
      if (!['thing', 'node', 'zone', 'player', 'stage', 'channel'].includes(ty.k)) {
        c.err(t, `Properties go on things, nodes, zones, players, stages, channels or the game, not on ${c.d(ty)}.`);
        return null;
      }
      return { k: 'type', ty };
    }
  }
}

export function checkProgram(prog: Program) {
  // 1. Gather what the files declare.
  const seenAction = new Map<string, string>();
  for (const file of prog.files) {
    const c = new Checker(prog, file, file.problems);
    for (const d of file.parsed.file.decls) {
      switch (d.k) {
        case 'define': {
          const why = c.nameProblem(d.name);
          if (why) c.err(d.nameSpan, why);
          const prev = prog.defines.get(d.name);
          // A game's own define takes the place of the library's (SPEC: library functions can be defined per game).
          if (prev && prev.file.path !== LIBRARY_PATH) c.err(d.nameSpan, `${d.name} is already defined in ${prev.file.path}.`);
          if (FUNCTIONS[d.name]) c.warn(d.nameSpan, `This takes the place of the built-in ${d.name}.`);
          const info: DefineInfo = { file, decl: d, params: d.params.map((p) => c.type(p.type)), returns: null };
          if (!prev || prev.file.path === LIBRARY_PATH) prog.defines.set(d.name, info);
          break;
        }
        case 'action': {
          const why = c.nameProblem(d.name);
          if (why) c.err(d.nameSpan, why);
          const key = `${file.owner?.id ?? ''}/${d.name}`;
          if (seenAction.has(key)) c.err(d.nameSpan, `There is already an action called ${d.name} ${file.owner ? `on ${file.owner.id}` : 'in the game’s rules'} (${seenAction.get(key)}).`);
          seenAction.set(key, file.path);
          prog.actions.push({ file, decl: d });
          break;
        }
        case 'rule':
          prog.rules.push({ file, decl: d });
          break;
        case 'property': {
          const why = c.nameProblem(d.name);
          if (why) {
            c.err(d.nameSpan, why);
            break;
          }
          const on = propTarget(c, d);
          const ty = c.type(d.type);
          if (d.start) {
            if (!constant(d.start)) c.err(d.start, 'A starting value is a number, a text, yes, no, nothing or [].');
            else {
              const st = c.expr(d.start);
              if (!fits(st, ty)) c.err(d.start, `This property holds ${c.d(ty)}; the starting value is ${c.d(st)}.`);
            }
          }
          if (!on) break;
          const list = prog.props.get(d.name) ?? [];
          const clash = list.find((p) => p.ty.k !== 'any' && ty.k !== 'any' && !(fits(p.ty, ty) && fits(ty, p.ty)));
          if (clash) c.err(d.type, `${d.name} is declared elsewhere as ${c.d(clash.ty)}; a property has one type wherever it is declared.`);
          list.push({ ty, on });
          prog.props.set(d.name, list);
          prog.propDecls.push({ file, decl: d, on, ty });
          break;
        }
      }
    }
  }

  // 2. Work out what each define gives back (twice, so defines that call later ones settle).
  for (let round = 0; round < 2; round++)
    for (const info of prog.defines.values()) {
      const c = new Checker(prog, info.file, []);
      c.decl(info.decl);
      info.file.locals.pop();
      const r = c.returns ?? [];
      let ty: Ty | null = null;
      for (const t of r) ty = ty ? (join(ty, t) ?? T.any) : t;
      info.returns = ty;
    }

  // 3. Check every declaration's body, with every name known.
  for (const file of prog.files) {
    const c = new Checker(prog, file, file.problems);
    for (const d of file.parsed.file.decls) {
      if (d.k === 'define') {
        c.decl(d);
        const info = prog.defines.get(d.name);
        if (info?.decl === d && c.returns && c.returns.length > 1) {
          const first = c.returns[0];
          if (c.returns.some((t) => !fits(t, first) && !fits(first, t))) c.err(d.nameSpan, `${d.name} gives back different types of value.`);
        }
      } else c.decl(d);
    }
    file.problems.sort((a, b) => a.from - b.from);
  }
}
