import type { BinaryOp, Decl, Expr, HeadParam, PropTarget, RulesFile, Span, Stmt, TypeExpr } from './ast';
import { tokenize, type Problem, type Token, type TokKind } from './tokens';

/**
 * Parses a rules file (SPEC: rule anatomy: a trigger keyword, an optional inline if, and
 * an indented body). A mistake is reported with where it is, and parsing carries on from
 * the next line, so one error does not hide the rest of the file.
 */

class Stop {
  constructor(
    readonly from: number,
    readonly to: number,
    readonly message: string,
  ) {}
}

/** The events that are also keywords (each action keyword is an event rules can hook). */
const KEYWORD_EVENTS = new Set(['move', 'flip', 'roll', 'shuffle', 'add', 'remove', 'pass', 'end', 'win', 'lose']);

const COMPARE: Record<string, BinaryOp> = { '==': '==', '!=': '!=', '<': '<', '<=': '<=', '>': '>', '>=': '>=' };

function describe(t: Token): string {
  switch (t.kind) {
    case 'newline':
      return 'the end of the line';
    case 'eof':
      return 'the end of the file';
    case 'indent':
      return 'an indented line';
    case 'dedent':
      return 'the end of the block';
    case 'text':
      return `"${t.value}"`;
    default:
      return t.value;
  }
}

class Parser {
  i = 0;
  constructor(
    readonly toks: Token[],
    readonly problems: Problem[],
  ) {}

  peek(o = 0): Token {
    return this.toks[Math.min(this.i + o, this.toks.length - 1)];
  }
  next(): Token {
    const t = this.peek();
    if (t.kind !== 'eof') this.i++;
    return t;
  }
  is(kind: TokKind, value?: string, o = 0): boolean {
    const t = this.peek(o);
    return t.kind === kind && (value === undefined || t.value === value);
  }
  accept(kind: TokKind, value?: string): Token | null {
    return this.is(kind, value) ? this.next() : null;
  }
  fail(message: string, t: Token = this.peek()): never {
    throw new Stop(t.from, Math.max(t.to, t.from + 1), message);
  }
  expect(kind: TokKind, value: string | undefined, what: string): Token {
    if (this.is(kind, value)) return this.next();
    const t = this.peek();
    if (kind === 'name' && t.kind === 'type') return this.fail(`${t.value}: names are lowercase, with underscores between words (capitals are for types).`);
    if (kind === 'name' && t.kind === 'keyword') return this.fail(`${t.value} is a keyword, so it cannot be a name; choose another.`);
    return this.fail(`Expected ${what}, found ${describe(t)}.`);
  }
  get last(): Token {
    return this.toks[Math.max(0, this.i - 1)];
  }

  report(e: unknown) {
    if (!(e instanceof Stop)) throw e;
    this.problems.push({ from: e.from, to: e.to, message: e.message, severity: 'error' });
  }

  /** Skips the rest of a line, and any indented block that belongs to it. */
  skipLine() {
    while (!this.is('newline') && !this.is('eof') && !this.is('dedent')) this.next();
    this.accept('newline');
    if (this.is('indent')) {
      let level = 0;
      do {
        const t = this.next();
        if (t.kind === 'indent') level++;
        if (t.kind === 'dedent') level--;
        if (t.kind === 'eof') return;
      } while (level > 0);
    }
  }

  endOfLine() {
    if (this.accept('newline') || this.is('eof') || this.is('dedent')) return;
    this.fail(`Expected the end of the line, found ${describe(this.peek())}.`);
  }

  // -------------------------------------------------------------------------------
  // Declarations

  file(): RulesFile {
    const decls: Decl[] = [];
    while (!this.is('eof')) {
      if (this.accept('newline')) continue;
      if (this.is('indent') || this.is('dedent')) {
        if (this.is('indent')) this.problems.push({ from: this.peek().from, to: this.peek().to + 1, message: 'This line is indented, but belongs to nothing above it.', severity: 'error' });
        this.skipLine();
        continue;
      }
      try {
        decls.push(this.decl());
      } catch (e) {
        this.report(e);
        this.skipLine();
      }
    }
    return { decls };
  }

  decl(): Decl {
    const t = this.peek();
    if (t.kind === 'keyword' && (t.value === 'on' || t.value === 'before' || t.value === 'after')) return this.rule();
    if (this.is('keyword', 'action')) return this.action();
    if (this.is('keyword', 'define')) return this.define();
    if (this.is('keyword', 'property')) return this.property();
    return this.fail(`A rules file holds rules (on, before, after), actions, defines and properties; ${describe(t)} cannot start one.`);
  }

  rule(): Decl {
    const start = this.next();
    const ev = this.peek();
    if (!(ev.kind === 'name' || (ev.kind === 'keyword' && KEYWORD_EVENTS.has(ev.value)))) this.fail(`Expected the event the rule answers (move, start, …), found ${describe(ev)}.`);
    this.next();
    const params: HeadParam[] = [];
    if (this.accept('op', '(')) {
      if (!this.accept('op', ')')) {
        do params.push(this.headParam());
        while (this.accept('op', ','));
        this.expect('op', ')', ')');
      }
    }
    const cond = this.accept('keyword', 'if') ? this.expr() : null;
    const headTo = this.last.to;
    const body = this.block();
    return { k: 'rule', when: start.value as 'on' | 'before' | 'after', event: ev.value, eventSpan: { from: ev.from, to: ev.to }, params, cond, body, from: start.from, to: this.last.to, headTo };
  }

  headParam(): HeadParam {
    const t = this.peek();
    if (t.kind === 'name' && this.is('op', ':', 1)) {
      this.next();
      this.next();
      const type = this.type();
      return { name: t.value, type, match: null, from: t.from, to: type.to };
    }
    if (t.kind === 'name' && (this.is('op', ',', 1) || this.is('op', ')', 1))) {
      this.next();
      return { name: t.value, type: null, match: null, from: t.from, to: t.to };
    }
    const e = this.expr();
    return { name: null, type: null, match: e, from: e.from, to: e.to };
  }

  action(): Decl {
    const start = this.next();
    const name = this.expect('name', undefined, 'the action’s name');
    const cond = this.accept('keyword', 'if') ? this.expr() : null;
    const headTo = this.last.to;
    const body = this.block();
    return { k: 'action', name: name.value, nameSpan: { from: name.from, to: name.to }, cond, body, from: start.from, to: this.last.to, headTo };
  }

  define(): Decl {
    const start = this.next();
    const name = this.expect('name', undefined, 'the name being defined');
    const params: { name: string; type: TypeExpr; span: Span }[] = [];
    this.expect('op', '(', '( after the name');
    if (!this.accept('op', ')')) {
      do {
        const p = this.expect('name', undefined, 'a detail’s name');
        this.expect('op', ':', ': and the detail’s type');
        const type = this.type();
        params.push({ name: p.value, type, span: { from: p.from, to: type.to } });
      } while (this.accept('op', ','));
      this.expect('op', ')', ')');
    }
    const headTo = this.last.to;
    const body = this.block();
    return { k: 'define', name: name.value, nameSpan: { from: name.from, to: name.to }, params, body, from: start.from, to: this.last.to, headTo };
  }

  property(): Decl {
    const start = this.next();
    const first = this.peek();
    let target: PropTarget;
    let name: Token;
    if (first.kind === 'type') {
      this.next();
      target = { k: 'type', name: first.value, from: first.from, to: first.to };
      this.expect('op', '.', '. and the property’s name');
      name = this.expect('name', undefined, 'the property’s name');
    } else if (this.accept('keyword', 'self')) {
      target = { k: 'self', from: first.from, to: first.to };
      this.expect('op', '.', '. and the property’s name');
      name = this.expect('name', undefined, 'the property’s name');
    } else {
      const parts: Token[] = [this.expect('name', undefined, 'what the property belongs to (a type, self, game or an ID)')];
      while (this.accept('op', '.')) parts.push(this.expect('name', undefined, 'a name'));
      if (parts.length === 2 && parts[0].value === 'game') target = { k: 'game', from: parts[0].from, to: parts[0].to };
      else if (parts.length === 3) target = { k: 'id', id: `${parts[0].value}.${parts[1].value}`, from: parts[0].from, to: parts[1].to };
      else return this.fail('Write property, then what it belongs to and its name: Player.score, self.used, game.round or template.market.used.', parts[0]);
      name = parts[parts.length - 1];
    }
    this.expect('op', ':', ': and the property’s type');
    const type = this.type();
    const startValue = this.accept('op', '=') ? this.expr() : null;
    const headTo = this.last.to;
    this.endOfLine();
    return { k: 'property', target, name: name.value, nameSpan: { from: name.from, to: name.to }, type, start: startValue, from: start.from, to: headTo, headTo };
  }

  type(): TypeExpr {
    const t = this.peek();
    if (t.kind !== 'type') return this.fail(`Expected a type (Number, Card, List of …), found ${describe(t)}.`);
    this.next();
    if (t.value === 'List') {
      this.expect('keyword', 'of', 'of after List');
      const of = this.type();
      return { k: 'list', of, from: t.from, to: of.to };
    }
    return { k: 'named', name: t.value, from: t.from, to: t.to };
  }

  // -------------------------------------------------------------------------------
  // Blocks and statements

  block(): Stmt[] {
    this.expect('op', ':', ': at the end of the line');
    if (!this.is('newline') && !this.is('eof')) {
      // One statement on the same line: if x: return
      const s = this.stmt();
      return [s];
    }
    this.accept('newline');
    if (!this.accept('indent')) return this.fail('Indent the lines that belong to this.');
    const out: Stmt[] = [];
    while (!this.is('dedent') && !this.is('eof')) {
      if (this.accept('newline')) continue;
      try {
        out.push(this.stmt());
      } catch (e) {
        this.report(e);
        this.skipLine();
      }
    }
    this.accept('dedent');
    return out;
  }

  stmt(): Stmt {
    const t = this.peek();
    // A keyword or a type name being set (move = 2, Total = 1): the name is the mistake.
    const sets = ['=', '+=', '-='].some((op) => this.is('op', op, 1));
    if (sets && t.kind === 'keyword' && t.value !== 'self' && t.value !== 'it' && t.value !== 'chosen') this.fail(`${t.value} is a keyword, so it cannot be a name; choose another.`);
    if (sets && t.kind === 'type') this.fail(`${t.value}: names are lowercase, with underscores between words (capitals are for types).`);
    if (t.kind === 'keyword') {
      switch (t.value) {
        case 'if':
          return this.ifStmt();
        case 'for': {
          this.next();
          this.expect('keyword', 'each', 'each after for');
          const name = this.expect('name', undefined, 'a name for each item');
          this.expect('keyword', 'in', 'in and the list');
          const list = this.expr();
          const body = this.block();
          return { k: 'for', name: name.value, nameSpan: { from: name.from, to: name.to }, list, body, from: t.from, to: this.last.to };
        }
        case 'repeat': {
          this.next();
          const count = this.expr();
          const body = this.block();
          return { k: 'repeat', count, body, from: t.from, to: this.last.to };
        }
        case 'while': {
          this.next();
          const cond = this.expr();
          const body = this.block();
          return { k: 'while', cond, body, from: t.from, to: this.last.to };
        }
        case 'else':
          return this.fail('This else follows no if.');
      }
      const s = this.simple();
      this.endOfLine();
      return s;
    }
    const s = this.simple();
    this.endOfLine();
    return s;
  }

  ifStmt(): Stmt {
    const start = this.next();
    const branches: { cond: Expr; body: Stmt[] }[] = [];
    let otherwise: Stmt[] | null = null;
    branches.push({ cond: this.expr(), body: this.block() });
    while (this.is('keyword', 'else')) {
      this.next();
      if (this.accept('keyword', 'if')) branches.push({ cond: this.expr(), body: this.block() });
      else {
        otherwise = this.block();
        break;
      }
    }
    return { k: 'if', branches, otherwise, from: start.from, to: this.last.to };
  }

  /** A statement that fits on one line. */
  simple(): Stmt {
    const t = this.peek();
    const at = t.from;
    const done = <T extends object>(s: T) => ({ ...s, from: at, to: this.last.to });
    if (t.kind === 'keyword') {
      switch (t.value) {
        case 'return': {
          this.next();
          const value = this.lineEnds() ? null : this.expr();
          return done({ k: 'return' as const, value });
        }
        case 'move': {
          this.next();
          const what = this.expr();
          this.expect('keyword', 'to', 'to and where it goes');
          return done({ k: 'move' as const, what, dest: this.expr() });
        }
        case 'flip': {
          this.next();
          const what = this.expr();
          const face = this.accept('keyword', 'to') ? this.expr() : null;
          return done({ k: 'flip' as const, what, face });
        }
        case 'roll':
          this.next();
          return done({ k: 'roll' as const, what: this.expr() });
        case 'shuffle':
          this.next();
          return done({ k: 'shuffle' as const, what: this.expr() });
        case 'add':
        case 'remove': {
          this.next();
          const amount = this.expr();
          const resource = this.expr();
          if (t.value === 'add') this.expect('keyword', 'to', 'to and the node');
          else this.expect('keyword', 'from', 'from and the node');
          return done({ k: t.value as 'add' | 'remove', amount, resource, node: this.expr() });
        }
        case 'note':
          this.next();
          return done({ k: 'note' as const, text: this.expr() });
        case 'ask': {
          this.next();
          const player = this.expr();
          const prompt = this.is('keyword', 'choose') ? null : this.expr();
          this.expect('keyword', 'choose', 'choose, how many and from what');
          const count = this.expr();
          this.expect('keyword', 'from', 'from and what to choose from');
          return done({ k: 'ask' as const, player, prompt, count, options: this.expr() });
        }
        case 'pass':
          this.next();
          return done({ k: 'pass' as const });
        case 'end':
          this.next();
          return done({ k: 'end' as const, what: this.expr() });
        case 'win':
        case 'lose':
          this.next();
          return done({ k: t.value as 'win' | 'lose', who: this.expr() });
        case 'refuse': {
          this.next();
          const reason = this.lineEnds() ? null : this.expr();
          return done({ k: 'refuse' as const, reason });
        }
      }
    }
    const e = this.expr();
    const op = this.peek();
    if (op.kind === 'op' && (op.value === '=' || op.value === '+=' || op.value === '-=')) {
      if (e.k !== 'name' && e.k !== 'path') this.fail('Only a name or a property can be set.', op);
      this.next();
      return done({ k: 'assign' as const, target: e, op: op.value as '=' | '+=' | '-=', value: this.expr() });
    }
    if (e.k === 'call') return done({ k: 'call' as const, call: e });
    return this.fail('This line does nothing: it neither changes the game nor calls a define.', { ...t, to: e.to } as Token);
  }

  lineEnds(): boolean {
    return this.is('newline') || this.is('eof') || this.is('dedent');
  }

  // -------------------------------------------------------------------------------
  // Expressions, loosest first

  expr(): Expr {
    let e = this.or();
    while (this.accept('keyword', 'where')) {
      const cond = this.or();
      e = { k: 'where', list: e, cond, from: e.from, to: cond.to };
    }
    return e;
  }

  or(): Expr {
    let e = this.and();
    while (this.accept('keyword', 'or')) {
      const r = this.and();
      e = { k: 'binary', op: 'or', l: e, r, from: e.from, to: r.to };
    }
    return e;
  }

  and(): Expr {
    let e = this.not();
    while (this.accept('keyword', 'and')) {
      const r = this.not();
      e = { k: 'binary', op: 'and', l: e, r, from: e.from, to: r.to };
    }
    return e;
  }

  not(): Expr {
    const t = this.accept('keyword', 'not');
    if (t) {
      const e = this.not();
      return { k: 'unary', op: 'not', e, from: t.from, to: e.to };
    }
    return this.compare();
  }

  compare(): Expr {
    const l = this.sum();
    const t = this.peek();
    if (t.kind === 'op' && COMPARE[t.value]) {
      this.next();
      const r = this.sum();
      return { k: 'binary', op: COMPARE[t.value], l, r, from: l.from, to: r.to };
    }
    if (this.accept('keyword', 'in')) {
      const r = this.sum();
      return { k: 'binary', op: 'in', l, r, from: l.from, to: r.to };
    }
    if (this.accept('keyword', 'is')) {
      const type = this.type();
      return { k: 'is', e: l, type, from: l.from, to: type.to };
    }
    return l;
  }

  sum(): Expr {
    let e = this.term();
    for (;;) {
      const t = this.peek();
      if (t.kind !== 'op' || (t.value !== '+' && t.value !== '-')) return e;
      this.next();
      const r = this.term();
      e = { k: 'binary', op: t.value as '+' | '-', l: e, r, from: e.from, to: r.to };
    }
  }

  term(): Expr {
    let e = this.unary();
    for (;;) {
      const t = this.peek();
      if (t.kind !== 'op' || (t.value !== '*' && t.value !== '/')) return e;
      this.next();
      const r = this.unary();
      e = { k: 'binary', op: t.value as '*' | '/', l: e, r, from: e.from, to: r.to };
    }
  }

  unary(): Expr {
    const t = this.accept('op', '-');
    if (t) {
      const e = this.unary();
      return { k: 'unary', op: '-', e, from: t.from, to: e.to };
    }
    return this.postfix();
  }

  postfix(): Expr {
    let e = this.primary();
    while (this.is('op', '.')) {
      this.next();
      const n = this.peek();
      if (n.kind !== 'name') this.fail(`Expected a name after the dot, found ${describe(n)}.`);
      this.next();
      e = { k: 'path', of: e, name: n.value, nameSpan: { from: n.from, to: n.to }, from: e.from, to: n.to };
    }
    return e;
  }

  primary(): Expr {
    const t = this.peek();
    const at = { from: t.from, to: t.to };
    switch (t.kind) {
      case 'number':
        this.next();
        return { k: 'num', v: Number(t.value), ...at };
      case 'text':
        this.next();
        return { k: 'text', v: t.value, ...at };
      case 'name': {
        this.next();
        if (this.is('op', '(')) {
          this.next();
          const args: Expr[] = [];
          if (!this.accept('op', ')')) {
            do args.push(this.expr());
            while (this.accept('op', ','));
            this.expect('op', ')', ') to close the call');
          }
          return { k: 'call', name: t.value, nameSpan: at, args, from: t.from, to: this.last.to };
        }
        return { k: 'name', name: t.value, ...at };
      }
      case 'keyword':
        switch (t.value) {
          case 'yes':
          case 'no':
            this.next();
            return { k: 'bool', v: t.value === 'yes', ...at };
          case 'nothing':
            this.next();
            return { k: 'nothing', ...at };
          case 'it':
            this.next();
            return { k: 'it', ...at };
          case 'self':
            this.next();
            return { k: 'self', ...at };
          case 'chosen':
            this.next();
            return { k: 'chosen', ...at };
        }
        return this.fail(`Expected a value, found the keyword ${t.value}.`);
      case 'op':
        if (t.value === '(') {
          this.next();
          const e = this.expr();
          this.expect('op', ')', ')');
          return { ...e, from: t.from, to: this.last.to };
        }
        if (t.value === '[') {
          this.next();
          const items: Expr[] = [];
          if (!this.accept('op', ']')) {
            do items.push(this.expr());
            while (this.accept('op', ','));
            this.expect('op', ']', '] to close the list');
          }
          return { k: 'list', items, from: t.from, to: this.last.to };
        }
        break;
      case 'type':
        return this.fail(`${t.value} is a type; a value is needed here.`);
    }
    return this.fail(`Expected a value, found ${describe(t)}.`);
  }
}

export interface Parsed {
  file: RulesFile;
  tokens: Token[];
  problems: Problem[];
}

export function parse(text: string): Parsed {
  const { tokens, problems } = tokenize(text);
  const p = new Parser(tokens, problems);
  const file = p.file();
  problems.sort((a, b) => a.from - b.from);
  return { file, tokens, problems };
}
