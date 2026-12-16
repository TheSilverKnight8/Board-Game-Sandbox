/**
 * The shape of a rules file once parsed. Every node keeps where it was written (`from`
 * and `to`, offsets into the text) so errors and the log can point at it.
 */

export interface Span {
  from: number;
  to: number;
}

export type TypeExpr = ({ k: 'named'; name: string } | { k: 'list'; of: TypeExpr }) & Span;

export type BinaryOp = '==' | '!=' | '<' | '<=' | '>' | '>=' | '+' | '-' | '*' | '/' | 'and' | 'or' | 'in';

export type Expr = (
  | { k: 'num'; v: number }
  | { k: 'text'; v: string }
  | { k: 'bool'; v: boolean }
  | { k: 'nothing' }
  | { k: 'it' }
  | { k: 'self' }
  | { k: 'chosen' }
  | { k: 'name'; name: string }
  | { k: 'path'; of: Expr; name: string; nameSpan: Span }
  | { k: 'call'; name: string; nameSpan: Span; args: Expr[] }
  | { k: 'list'; items: Expr[] }
  | { k: 'unary'; op: '-' | 'not'; e: Expr }
  | { k: 'binary'; op: BinaryOp; l: Expr; r: Expr }
  | { k: 'is'; e: Expr; type: TypeExpr }
  | { k: 'where'; list: Expr; cond: Expr }
) &
  Span;

export type Stmt = (
  | { k: 'if'; branches: { cond: Expr; body: Stmt[] }[]; otherwise: Stmt[] | null }
  | { k: 'for'; name: string; nameSpan: Span; list: Expr; body: Stmt[] }
  | { k: 'repeat'; count: Expr; body: Stmt[] }
  | { k: 'while'; cond: Expr; body: Stmt[] }
  | { k: 'return'; value: Expr | null }
  | { k: 'move'; what: Expr; dest: Expr }
  | { k: 'flip'; what: Expr; face: Expr | null }
  | { k: 'roll'; what: Expr }
  | { k: 'shuffle'; what: Expr }
  | { k: 'add' | 'remove'; amount: Expr; resource: Expr; node: Expr }
  | { k: 'note'; text: Expr }
  | { k: 'ask'; player: Expr; prompt: Expr | null; count: Expr; options: Expr }
  | { k: 'pass' }
  | { k: 'end'; what: Expr }
  | { k: 'win' | 'lose'; who: Expr }
  | { k: 'refuse'; reason: Expr | null }
  | { k: 'assign'; target: Expr; op: '=' | '+=' | '-='; value: Expr }
  | { k: 'call'; call: Expr & { k: 'call' } }
) &
  Span;

/** A detail of a rule's event: a name to bind (with a type that narrows it), or a value it must equal (self, game, an ID). */
export interface HeadParam extends Span {
  name: string | null;
  type: TypeExpr | null;
  match: Expr | null;
}

export type Decl = (
  | { k: 'rule'; when: 'on' | 'before' | 'after'; event: string; eventSpan: Span; params: HeadParam[]; cond: Expr | null; body: Stmt[] }
  | { k: 'action'; name: string; nameSpan: Span; cond: Expr | null; body: Stmt[] }
  | { k: 'define'; name: string; nameSpan: Span; params: { name: string; type: TypeExpr; span: Span }[]; body: Stmt[] }
  | { k: 'property'; target: PropTarget; name: string; nameSpan: Span; type: TypeExpr; start: Expr | null }
) &
  Span & {
    /** Where the head ends (before the body), for naming the rule in the log. */
    headTo: number;
  };

/** What a property is declared on: a type (Player, Card), self, the game, or an ID (template.market). */
export type PropTarget = ({ k: 'type'; name: string } | { k: 'self' } | { k: 'game' } | { k: 'id'; id: string }) & Span;

export interface RulesFile {
  decls: Decl[];
}
