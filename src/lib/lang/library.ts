import { T, type Ty } from './types';

/**
 * The built-in names (the starter library approved with the keywords; not keywords, and
 * a game can define its own functions in their place): values, functions and events.
 */

export const BUILTIN_VALUES: Record<string, { ty: Ty; doc: string }> = {
  players: { ty: T.list(T.player), doc: 'The seats still in play, in seat order.' },
  actor: { ty: T.player, doc: 'The player taking the action being run.' },
  turn: { ty: T.turn, doc: 'The turn under way.' },
  game: { ty: T.game, doc: 'The game itself, for game-wide properties.' },
};

export interface FnSig {
  doc: string;
  /** Works out the result's type from the details' types, or says what is wrong. */
  check(args: Ty[]): Ty | string;
}

const isNumbers = (t: Ty) => t.k === 'any' || (t.k === 'list' && (t.of.k === 'number' || t.of.k === 'any'));
const isList = (t: Ty) => t.k === 'any' || t.k === 'list';

export const FUNCTIONS: Record<string, FnSig> = {
  count: {
    doc: 'count(list): how many items the list has.',
    check: (a) => (a.length === 1 && isList(a[0]) ? T.number : 'count takes one list: count(p.hand.things).'),
  },
  total: {
    doc: 'total(list): the numbers added up; for dice, the faces that are up, read as numbers.',
    check: (a) => (a.length === 1 && (isNumbers(a[0]) || (a[0].k === 'list' && a[0].of.k === 'thing')) ? T.number : 'total takes one list of numbers or dice: total(dice).'),
  },
  floor: {
    doc: 'floor(n): n rounded down to a whole number.',
    check: (a) => (a.length === 1 && (a[0].k === 'number' || a[0].k === 'any') ? T.number : 'floor takes one number: floor(n / 2).'),
  },
  max: {
    doc: 'max(a, b, …) or max(list): the highest number.',
    check: (a) => (a.length === 1 ? (isNumbers(a[0]) ? T.number : 'max takes numbers, or one list of numbers.') : a.length >= 2 && a.every((x) => x.k === 'number' || x.k === 'any') ? T.number : 'max takes numbers, or one list of numbers.'),
  },
  min: {
    doc: 'min(a, b, …) or min(list): the lowest number.',
    check: (a) => (a.length === 1 ? (isNumbers(a[0]) ? T.number : 'min takes numbers, or one list of numbers.') : a.length >= 2 && a.every((x) => x.k === 'number' || x.k === 'any') ? T.number : 'min takes numbers, or one list of numbers.'),
  },
  top: {
    doc: 'top(node): the thing on top of the node, or nothing when it is empty.',
    check: (a) => (a.length === 1 && (a[0].k === 'node' || a[0].k === 'any') ? T.thing : 'top takes one node: top(p.hand).'),
  },
  random: {
    doc: 'random(list): one item of the list, picked by the seeded generator (nothing when the list is empty).',
    check: (a) => (a.length === 1 && isList(a[0]) ? (a[0].k === 'list' ? a[0].of : T.any) : 'random takes one list: random(node.bag.things).'),
  },
};

/** Functions written in the language itself (SPEC: draw is a library function built from keywords). */
export const LIBRARY_SOURCE = `# The starter library. A game can define its own in place of any of these.

# Moves things one by one from the top of a node to another; from a bag, at random.
define draw(source: Node, target: Node, n: Number):
    repeat n:
        if count(source.things) == 0:
            return
        if source.holds == "bag":
            move random(source.things) to target
        else:
            move top(source) to target
`;

export const LIBRARY_PATH = '(library)';

export interface EventSig {
  details: { name: string; ty: Ty }[];
  doc: string;
  /** Whether a before rule may refuse it. */
  refusable: boolean;
}

/** The engine's events (SPEC: every action announces itself). */
export const EVENTS: Record<string, EventSig> = {
  move: {
    details: [
      { name: 'thing', ty: T.thing },
      { name: 'source', ty: T.node },
      { name: 'target', ty: T.node },
      { name: 'channel', ty: T.channel },
    ],
    doc: 'A thing moves: the thing, the node it leaves, the node it goes to, and the channel it travels along (nothing for a move by rules).',
    refusable: true,
  },
  flip: {
    details: [
      { name: 'thing', ty: T.thing },
      { name: 'old_face', ty: T.text },
      { name: 'new_face', ty: T.text },
    ],
    doc: 'A thing turns to another face: the thing, the face that was up, and the face that is up now.',
    refusable: true,
  },
  roll: { details: [{ name: 'dice', ty: T.list({ k: 'thing', kind: 'kind.die' }) }], doc: 'Dice are rolled: the dice, with their new faces up.', refusable: true },
  shuffle: { details: [{ name: 'node', ty: T.node }], doc: 'A node is shuffled.', refusable: true },
  add: {
    details: [
      { name: 'node', ty: T.node },
      { name: 'resource', ty: T.resource },
      { name: 'amount', ty: T.number },
    ],
    doc: 'A resource count rises: the node, the resource, and by how much.',
    refusable: true,
  },
  remove: {
    details: [
      { name: 'node', ty: T.node },
      { name: 'resource', ty: T.resource },
      { name: 'amount', ty: T.number },
    ],
    doc: 'A resource count falls: the node, the resource, and by how much.',
    refusable: true,
  },
  pass: { details: [{ name: 'player', ty: T.player }], doc: 'A player passes.', refusable: true },
  start: { details: [{ name: 'what', ty: T.moment }], doc: 'A turn, a run of a stage, or the game starts. Say which: start(t: Turn), start(s: Stage), start(stage.round) or start(game).', refusable: false },
  end: { details: [{ name: 'what', ty: T.moment }], doc: 'A turn, a run of a stage, or the game ends. Say which: end(t: Turn), end(s: Stage), end(stage.round) or end(game). Only the end of a turn can be refused.', refusable: true },
  win: { details: [{ name: 'who', ty: T.list(T.player) }], doc: 'Players win, and the game ends.', refusable: false },
  lose: { details: [{ name: 'who', ty: T.list(T.player) }], doc: 'Players lose and are out.', refusable: false },
};
