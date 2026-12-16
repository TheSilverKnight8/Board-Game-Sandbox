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
}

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
      /** How it was taken: picked by hand, the top of a stack, at random from a bag, or chosen in place of a random draw. */
      how: 'hand' | 'top' | 'random' | 'forced';
      /** The owner before and after, when moving into a seat's zone changed it. */
      owner?: [number | null, number | null];
      free?: boolean;
    }
  | { kind: 'face'; thing: string; from: string; to: string; how: 'flip' | 'roll' | 'forced' }
  | { kind: 'shuffle'; place: Place; before: string[]; after: string[] }
  | { kind: 'count'; place: Place; resource: string; from: number; to: number; free?: boolean }
  | { kind: 'transfer'; resource: string; from: Place; to: Place; amount: number; free?: boolean };

/** What an action announces before and after it resolves (SPEC: every action announces itself). Rules listen from Stage 5. */
export interface GameEvent {
  when: 'before' | 'after';
  name: Change['kind'] | 'action';
  seat: number | null;
  thing?: string;
  from?: Place;
  to?: Place;
}

export type EntryKind = 'setup' | 'stage' | 'turn' | 'action' | 'pass' | 'end_turn' | 'window' | 'response' | 'resolve' | 'sealed' | 'reveal' | 'out' | 'end' | 'note';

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

/** A playtest. */
export interface Game {
  seats: number;
  seed: string;
  /** steps[0] is the setup; `cursor` is the last step in effect (earlier ones when stepping back). */
  steps: Step[];
  cursor: number;
  /** The action being made, change by change, before End action: states[0] is where it started, states[i] the state after change i. */
  draft: { seat: number; changes: Change[]; states: GameState[] } | null;
}

export class EngineError extends Error {}
