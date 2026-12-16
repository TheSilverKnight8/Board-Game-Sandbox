/**
 * The language's types (SPEC: Card, Node, Zone, Player and Stage are language types; Caleb:
 * Thing, plus one type per kind). Values of the definitions IDs name (a template, a node
 * type) have types too, though rules do not write their names.
 */

export type Ty =
  | { k: 'number' }
  | { k: 'text' }
  | { k: 'yesno' }
  | { k: 'nothing' }
  /** Unknown, because of an error already reported: anything goes, so one mistake is not reported twice. */
  | { k: 'any' }
  /** A thing: any (kind null), or one kind's; a rule on a template or a component knows which. */
  | { k: 'thing'; kind: string | null; template?: string; component?: string }
  | { k: 'node' }
  | { k: 'zone' }
  | { k: 'player' }
  | { k: 'stage' }
  | { k: 'channel' }
  | { k: 'turn' }
  | { k: 'resource' }
  | { k: 'game' }
  | { k: 'template' }
  | { k: 'component' }
  | { k: 'node_type' }
  | { k: 'channel_type' }
  | { k: 'kind' }
  /** What start and end are about: a turn, a stage's run, or the game. */
  | { k: 'moment' }
  | { k: 'list'; of: Ty };

export const T = {
  number: { k: 'number' } as Ty,
  text: { k: 'text' } as Ty,
  yesno: { k: 'yesno' } as Ty,
  nothing: { k: 'nothing' } as Ty,
  any: { k: 'any' } as Ty,
  thing: { k: 'thing', kind: null } as Ty,
  node: { k: 'node' } as Ty,
  zone: { k: 'zone' } as Ty,
  player: { k: 'player' } as Ty,
  stage: { k: 'stage' } as Ty,
  channel: { k: 'channel' } as Ty,
  turn: { k: 'turn' } as Ty,
  resource: { k: 'resource' } as Ty,
  game: { k: 'game' } as Ty,
  template: { k: 'template' } as Ty,
  component: { k: 'component' } as Ty,
  nodeType: { k: 'node_type' } as Ty,
  channelType: { k: 'channel_type' } as Ty,
  kind: { k: 'kind' } as Ty,
  moment: { k: 'moment' } as Ty,
  list: (of: Ty): Ty => ({ k: 'list', of }),
};

/** Type names a rule can write, besides the kinds' (Card, Ship). */
export const NAMED_TYPES: Record<string, Ty> = {
  Number: T.number,
  Text: T.text,
  YesNo: T.yesno,
  Thing: T.thing,
  Node: T.node,
  Zone: T.zone,
  Player: T.player,
  Stage: T.stage,
  Channel: T.channel,
  Turn: T.turn,
  Resource: T.resource,
};

/** A kind's type name: kind.card is Card, kind.sea_ship is SeaShip. */
export function kindTypeName(kindId: string): string {
  const name = kindId.slice(kindId.indexOf('.') + 1);
  return name
    .split('_')
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('');
}

const PLAIN: Record<string, string> = {
  number: 'a number',
  text: 'text',
  yesno: 'a yes or no',
  nothing: 'nothing',
  any: 'anything',
  node: 'a node',
  zone: 'a zone',
  player: 'a player',
  stage: 'a stage',
  channel: 'a channel',
  turn: 'a turn',
  resource: 'a resource',
  game: 'the game',
  template: 'a template',
  component: 'a component',
  node_type: 'a node type',
  channel_type: 'a channel type',
  kind: 'a kind',
  moment: 'a turn, a stage or the game',
};

/** How a type reads in messages: "a card", "a list of players". */
export function describeTy(t: Ty, kindNames?: (kind: string) => string): string {
  if (t.k === 'list') return `a list of ${plural(t.of, kindNames)}`;
  if (t.k === 'thing') {
    if (!t.kind) return 'a thing';
    const n = kindNames ? kindNames(t.kind) : kindTypeName(t.kind);
    return `${/^[AEIOU]/.test(n) ? 'an' : 'a'} ${n.toLowerCase()}`;
  }
  return PLAIN[t.k];
}

function plural(t: Ty, kindNames?: (kind: string) => string): string {
  const one = describeTy(t, kindNames).replace(/^(a|an) /, '');
  if (t.k === 'list') return `lists of ${one.replace(/^a list of /, '')}`;
  if (one === 'text' || one === 'anything' || one === 'nothing' || one === 'the game') return one;
  if (one.endsWith('y') && !one.endsWith('ay')) return `${one.slice(0, -1)}ies`;
  if (one.endsWith('s')) return one;
  if (one === 'a yes or no' || one === 'yes or no') return 'yes or no values';
  return `${one}s`;
}

/** Whether a value of type `from` can go where `to` is wanted. */
export function fits(from: Ty, to: Ty): boolean {
  if (from.k === 'any' || to.k === 'any') return true;
  // Nothing fits any reference or list (no owner, an empty node's top).
  if (from.k === 'nothing') return !['number', 'text', 'yesno'].includes(to.k);
  if (to.k === 'moment') return from.k === 'turn' || from.k === 'stage' || from.k === 'game' || from.k === 'moment';
  if (from.k !== to.k) return false;
  if (from.k === 'thing' && to.k === 'thing') return to.kind === null || from.kind === to.kind;
  if (from.k === 'list' && to.k === 'list') return fits(from.of, to.of);
  return true;
}

/** Whether two values can be compared with == and !=. */
export function comparable(a: Ty, b: Ty): boolean {
  return fits(a, b) || fits(b, a);
}

export function sameTy(a: Ty, b: Ty): boolean {
  if (a.k !== b.k) return false;
  if (a.k === 'thing' && b.k === 'thing') return a.kind === b.kind;
  if (a.k === 'list' && b.k === 'list') return sameTy(a.of, b.of);
  return true;
}

/** The narrower common type of two, for lists that mix kinds: cards and pieces make a list of things. */
export function join(a: Ty, b: Ty): Ty | null {
  if (a.k === 'any') return b;
  if (b.k === 'any') return a;
  if (a.k === 'nothing') return b;
  if (b.k === 'nothing') return a;
  if (a.k === 'thing' && b.k === 'thing') return a.kind === b.kind ? { k: 'thing', kind: a.kind } : T.thing;
  if (a.k === 'list' && b.k === 'list') {
    const of = join(a.of, b.of);
    return of ? T.list(of) : null;
  }
  return a.k === b.k ? a : null;
}
