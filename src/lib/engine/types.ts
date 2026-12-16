import type { Rng } from './random';

/**
 * The engine's game state (SPEC: Platform and play; Turn and phase structure). It is
 * plain data, changed only by log entries, so it can be stepped through, replayed, and
 * later kept on a server that sends each player only what they may see.
 */

/**
 * A place things can be: a node, or a seat's copy of a node in a per-seat zone
 * (`node.hand@2`). Seat 1's copy is the zone as drawn, but in a game it is `@1` too.
 */
export type Place = string;

export const placeOf = (node: string, seat: number | null): Place => (seat === null ? node : `${node}@${seat}`);

export function parsePlace(place: Place): { node: string; seat: number | null } {
  const at = place.lastIndexOf('@');
  return at < 0 ? { node: place, seat: null } : { node: place.slice(0, at), seat: Number(place.slice(at + 1)) };
}

/**
 * A value in the rules (Stage 5): a number, text, yes or no, nothing, a list, or a
 * reference to something in the game. Plain data, so properties can be kept in the state.
 */
export type Ref =
  | { r: 'thing'; id: string }
  | { r: 'node'; place: Place }
  /** A zone; in a per-seat zone, one seat's copy, or every seat's when `seat` is null. */
  | { r: 'zone'; id: string; seat: number | null }
  | { r: 'player'; seat: number }
  | { r: 'stage'; id: string }
  | { r: 'channel'; id: string }
  /** A turn: `key` tells it from every other turn of the game. */
  | { r: 'turn'; key: string; seat: number | null; stage: string; depth: number }
  | { r: 'resource'; id: string }
  /** A definition the rules can name: a template, a component, a type or a kind. */
  | { r: 'id'; id: string }
  | { r: 'game' };

export type Value = number | string | boolean | null | Ref | Value[];

export const isRef = (v: Value): v is Ref => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One copy of a component in play (SPEC: every card and game piece is a distinct object). Its ID is `card.harbour#2`. */
export interface Thing {
  id: string;
  component: string;
  template: string;
  /** The face that is up. */
  face: string;
  owner: number | null;
}

/**
 * Where the game is in its stages: one frame per stage from the top down to the one being
 * played. The top frame stands for the game itself (stage '').
 */
export interface Frame {
  stage: string;
  /** Which run of the stage this is, since the stage above last started it. */
  run: number;
  /** The seats this run goes through, in order. */
  seats: number[];
  /** Which of them has its turn now. */
  turn: number;
  /** For a stage with stages inside: which of them is being played. */
  child: number;
  /** Actions in the current turn. */
  actions: number;
  /** Seats that have passed in this run (a stage that ends when every seat has passed). */
  passed: number[];
  /** A simultaneous stage: seats that have finished their part. */
  done: number[];
}

/** An action waiting for responses before it resolves (SPEC: response windows). */
export interface Window {
  /** Whose action it is. */
  seat: number;
  changes: Change[];
  /** The seats still to respond, in order. */
  responders: number[];
  /** A named action waiting to be taken once the responses are in (Stage 5). */
  action?: { name: string; self: Value };
}

export interface Result {
  winners: number[];
  text: string;
  /** The condition that ended the game, or null when the stages ran out. */
  by: string | null;
}

export interface GameState {
  things: Record<string, Thing>;
  /** What each place holds, top first. */
  places: Record<Place, string[]>;
  /** Where each thing is. */
  where: Record<string, Place>;
  /** Resource counts by place, then resource. */
  counts: Record<Place, Record<string, number>>;
  rng: Rng;
  time: Frame[];
  /** How many runs of each stage have started, and ended, in the whole game. */
  starts: Record<string, number>;
  ends: Record<string, number>;
  /** Seats that are out of the game. */
  out: number[];
  window: Window | null;
  /** A secret simultaneous stage: each seat's actions, hidden until every seat is done. */
  sealed: Record<number, Change[][]>;
  /** How many times each position has come up (SPEC: history-based results). */
  seen: Record<string, number>;
  /** The seat that acted last, for conditions about "the seat concerned". */
  last: number | null;
  over: Result | null;
  /** Properties declared by rules (Stage 5), by `propKey`; one not set has its declared starting value. */
  props: Record<string, Value>;
}

/** Where a property's value is kept: `p:2.score`, `t:card.gull#1.used`, `g.round`. */
export function refKey(v: Ref): string {
  switch (v.r) {
    case 'thing':
      return `t:${v.id}`;
    case 'node':
      return `n:${v.place}`;
    case 'zone':
      return v.seat === null ? `z:${v.id}` : `z:${v.id}@${v.seat}`;
    case 'player':
      return `p:${v.seat}`;
    case 'stage':
      return `s:${v.id}`;
    case 'channel':
      return `c:${v.id}`;
    case 'turn':
      return `u:${v.key}`;
    case 'resource':
    case 'id':
      return `i:${v.id}`;
    case 'game':
      return 'g';
  }
}

export const propKey = (target: Ref, name: string) => `${refKey(target)}.${name}`;

/**
 * One change to the game, with its result fixed: a random draw or roll keeps what came
 * up, so a replay, or an action resolved after a response window, gives the same thing.
 */
export type Change =
  | {
      kind: 'move';
      thing: string;
      from: Place;
      to: Place;
      /** Where in the place it goes: 0 is the top. */
      at: number;
      /** How it was taken: picked by hand, the top of a stack, at random from a bag, chosen in place of a random draw, or moved by rules. */
      how: 'hand' | 'top' | 'random' | 'forced' | 'rule';
      /** The owner before and after, when moving into a seat's zone changed it. */
      owner?: [number | null, number | null];
      free?: boolean;
      /** The channel it travelled along, when a hand move took one. */
      channel?: string;
      rule?: true;
    }
  | { kind: 'face'; thing: string; from: string; to: string; how: 'flip' | 'roll' | 'forced'; rule?: true }
  | { kind: 'shuffle'; place: Place; before: string[]; after: string[]; rule?: true }
  | { kind: 'count'; place: Place; resource: string; from: number; to: number; free?: boolean; rule?: true }
  | { kind: 'transfer'; resource: string; from: Place; to: Place; amount: number; free?: boolean; rule?: true }
  /** Rules give a thing to a player, or to no one (Stage 5). */
  | { kind: 'owner'; thing: string; from: number | null; to: number | null; rule?: true }
  /** Rules set a declared property (Stage 5). */
  | { kind: 'prop'; target: Ref; name: string; from: Value; to: Value; rule?: true };

/** What an action announces before and after it resolves (SPEC: every action announces itself). Rules listen from Stage 5. */
export interface GameEvent {
  when: 'before' | 'after';
  name: Change['kind'] | 'action';
  seat: number | null;
  thing?: string;
  from?: Place;
  to?: Place;
}

export type EntryKind = 'setup' | 'stage' | 'turn' | 'action' | 'pass' | 'end_turn' | 'window' | 'response' | 'resolve' | 'sealed' | 'reveal' | 'out' | 'end' | 'note' | 'rule' | 'ask' | 'refused';

/** A line of the history log (SPEC: every change is recorded as a log entry). */
export interface Entry {
  kind: EntryKind;
  /** How deep in the stages it happened, for showing the log grouped. */
  depth: number;
  stage: string | null;
  seat: number | null;
  changes: Change[];
  events: GameEvent[];
  /** Changes that no longer fit when an action resolved, and were skipped. */
  skipped: Change[];
  note: string;
}

/** A step of the log: what a player did and what followed from it, with the state after it. */
export interface Step {
  entries: Entry[];
  state: GameState;
}

/** What rules may make a player pick instead of the seeded generator (SPEC: force a draw or roll): a face for the next roll, a thing for the next random pick. */
export interface Force {
  face?: string;
  thing?: string;
}

/** What a person did, kept so it can be done again from the same state with the answers given so far (Stage 5: an ask waits for its answer). */
export type Input =
  | { kind: 'begin' }
  | { kind: 'act'; req: import('./game').Request; as: number; free: boolean }
  | { kind: 'end-action' }
  | { kind: 'pass'; as: number }
  | { kind: 'end-turn'; as: number; free: boolean }
  | { kind: 'action'; name: string; self: Value; as: number };

/** A question from the rules, waiting for a player (Caleb: the choices marked on the board and listed). */
export interface Ask {
  seat: number;
  prompt: string;
  /** How many to choose. */
  count: number;
  options: Value[];
  /** Where in the rules it was asked, for the log. */
  where: string;
}

/** An input stopped at an ask: the game stays as it was until it is answered and done again. */
export interface Pending {
  input: Input;
  /** The answers given so far, in order: the indices of the options chosen. */
  answers: number[][];
  ask: Ask;
  /** The game as it stands at the question, and what has been logged so far, to show while it waits. */
  state: GameState;
  entries: Entry[];
}

/** One hand change of the action being made, with what rules did because of it (Stage 5). */
export interface DraftItem {
  /** How many of the draft's changes it made: its hand change first, then the rules'. */
  size: number;
  /** What the rules logged. */
  entries: Entry[];
  /** What the rules asked to happen once the action ends (end turn, pass, win, lose, end a stage or the game). */
  controls: Control[];
  /** The forced picks queued before it, given back when it is taken back. */
  force: Force[];
}

/** Something rules asked to happen once the event that led to it is done. */
export type Control =
  | { kind: 'end-turn'; key: string }
  | { kind: 'end-stage'; stage: string }
  | { kind: 'end-game' }
  | { kind: 'pass'; seat: number }
  | { kind: 'win'; seats: number[] }
  | { kind: 'lose'; seats: number[] };

/** A playtest. */
export interface Game {
  seats: number;
  seed: string;
  /** steps[0] is the setup; `cursor` is the last step in effect (earlier ones when stepping back). */
  steps: Step[];
  cursor: number;
  /** The action being made, change by change, before End action: states[0] is where it started, states[i] the state after change i. */
  draft: { seat: number; changes: Change[]; states: GameState[]; items: DraftItem[] } | null;
  /** An input waiting for a player to answer the rules (Stage 5). */
  pending: Pending | null;
  /** Picks the designer forced for the rules' next rolls and random picks, used in order as they fit (SPEC: force a draw or roll). */
  force: Force[];
}

export class EngineError extends Error {}
