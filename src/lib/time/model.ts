/**
 * Time (SPEC: Turn and phase structure). A game's time is a tree of stages: one stage
 * block that can hold other stages, so each game builds only the levels it needs (round,
 * phase, turn, action). Every stage says who acts in it and when it ends. Game-end
 * conditions say when the game is over and who has won.
 *
 * In Stage 4 rules are properties only: what a stage does, besides letting seats act by
 * hand, comes with the language in Stage 5.
 */

/**
 * Who acts in a stage (SPEC: fixed rotation, dynamic order, simultaneous, automatic), and
 * `above` (Caleb): the seat whose turn it is in the stage above.
 */
export type Actors = 'rotation' | 'dynamic' | 'simultaneous' | 'automatic' | 'above';
export const ACTORS: readonly Actors[] = ['rotation', 'dynamic', 'simultaneous', 'automatic', 'above'];

/**
 * How a dynamic order is found: the first seat moves on by one each run, the seats'
 * markers along a track of nodes, or the rules (Stage 5: the stage's `order`, set by its
 * rules; every seat in play, in seat order, until they set it).
 */
export type Order = 'rotate' | 'track' | 'rules';
export const ORDERS: readonly Order[] = ['rotate', 'track', 'rules'];

/**
 * When a seat's part of a stage ends (SPEC: a fixed action count, all players passed, the
 * player chooses to stop, or a resource runs out).
 */
export type EndBy = 'actions' | 'choice' | 'passed' | 'empty';
export const END_BYS: readonly EndBy[] = ['actions', 'choice', 'passed', 'empty'];

export interface StageEnd {
  by: EndBy;
  /** `actions`: how many make a turn. `passed`: the most one turn may have, or null for no limit. */
  count: number | null;
  /** `empty`: the node that runs out (in a per-seat zone, each seat's own copy). */
  node: string | null;
  /** `empty`: the resource whose count reaching zero ends it, or null for the node holding no things. */
  resource: string | null;
}

export interface Stage {
  id: string;
  name: string;
  actors: Actors;
  /** `dynamic`: how the order is found. */
  order: Order;
  /** `dynamic` by track: the track's nodes, first to last. */
  track: string[];
  /** `dynamic` by track: the component or template that marks a seat, or null for anything the seat owns. */
  marker: string | null;
  /** `simultaneous`: each seat's changes stay hidden from the others until all are done. */
  secret: boolean;
  /** How many times it runs each time the stage above it runs, or null for until the game ends. */
  runs: number | null;
  /** When a seat's part ends; used by stages with no stages inside. */
  end: StageEnd;
  /** Its actions open a response window (Caleb: a stage setting). */
  responses: boolean;
  /** The stages inside it, in order. */
  stages: Stage[];
}

/** What a game-end condition looks for. */
export type EndKind = 'count' | 'things' | 'stage_runs' | 'repeat' | 'one_left';
export const END_KINDS: readonly EndKind[] = ['count', 'things', 'stage_runs', 'repeat', 'one_left'];

export type Compare = 'at_least' | 'at_most';
export const COMPARES: readonly Compare[] = ['at_least', 'at_most'];

/** What happens when a condition is met. */
export type OutcomeKind = 'seat_wins' | 'seat_out' | 'all_win' | 'all_lose' | 'draw' | 'highest' | 'lowest';
export const OUTCOMES: readonly OutcomeKind[] = ['seat_wins', 'seat_out', 'all_win', 'all_lose', 'draw', 'highest', 'lowest'];

/** A game-end condition (SPEC: Game end and victory). */
export interface GameEnd {
  id: string;
  name: string;
  kind: EndKind;
  /** `count` and `things`: the node looked at (in a per-seat zone, each seat's copy). */
  node: string | null;
  /** `count`: the resource counted. */
  resource: string | null;
  compare: Compare;
  /** `count` and `things`: the number compared with; `stage_runs` and `repeat`: how many times. */
  value: number;
  /** `stage_runs`: the stage counted. */
  stage: string | null;
  /** When it is checked: after every action (null), or each time a run of this stage ends. */
  check: string | null;
  outcome: OutcomeKind;
  /** `highest` and `lowest`: the node (in a per-seat zone) and the resource whose counts are compared. */
  scoreNode: string | null;
  scoreResource: string | null;
}

export const ACTORS_LABEL: Record<Actors, string> = {
  rotation: 'Fixed rotation',
  dynamic: 'Dynamic order',
  simultaneous: 'Simultaneous',
  automatic: 'Automatic (no one)',
  above: 'The seat of the stage above',
};

export const END_LABEL: Record<EndBy, string> = {
  actions: 'After a number of actions',
  choice: 'When the player ends the turn',
  passed: 'When every seat has passed',
  empty: 'When a node runs out',
};

export const END_KIND_LABEL: Record<EndKind, string> = {
  count: 'A resource count reaches a value',
  things: 'A node holds a number of things',
  stage_runs: 'A stage has run a number of times',
  repeat: 'The same position comes up again',
  one_left: 'Only one seat is left in play',
};

export const OUTCOME_LABEL: Record<OutcomeKind, string> = {
  seat_wins: 'The seat concerned wins',
  seat_out: 'The seat concerned is out',
  all_win: 'Everyone wins together',
  all_lose: 'Everyone loses together',
  draw: 'No winner (a draw)',
  highest: 'The highest count wins',
  lowest: 'The lowest count wins',
};

export const newStageEnd = (): StageEnd => ({ by: 'choice', count: null, node: null, resource: null });

/** A new stage: at the top it goes around the seats until the game ends; inside another, it is that seat's, once. */
export function newStage(id: string, name: string, top: boolean): Stage {
  return {
    id,
    name,
    actors: top ? 'rotation' : 'above',
    order: 'rotate',
    track: [],
    marker: null,
    secret: false,
    runs: top ? null : 1,
    end: newStageEnd(),
    responses: false,
    stages: [],
  };
}

export function newGameEnd(id: string, name: string): GameEnd {
  return { id, name, kind: 'count', node: null, resource: null, compare: 'at_least', value: 10, stage: null, check: null, outcome: 'seat_wins', scoreNode: null, scoreResource: null };
}

// ---------------------------------------------------------------------------------
// The tree

/** Every stage, depth first, with the stage it is inside (null at the top) and its depth. */
export function flatStages(stages: readonly Stage[]): { stage: Stage; parent: Stage | null; depth: number }[] {
  const out: { stage: Stage; parent: Stage | null; depth: number }[] = [];
  const walk = (list: readonly Stage[], parent: Stage | null, depth: number) => {
    for (const s of list) {
      out.push({ stage: s, parent, depth });
      walk(s.stages, s, depth + 1);
    }
  };
  walk(stages, null, 0);
  return out;
}

export function findStage(stages: readonly Stage[], id: string): Stage | undefined {
  return flatStages(stages).find((x) => x.stage.id === id)?.stage;
}

/** The stage tree with one stage changed (or removed, when `f` gives null). */
export function mapStage(stages: readonly Stage[], id: string, f: (s: Stage) => Stage | null): Stage[] {
  const out: Stage[] = [];
  for (const s of stages) {
    if (s.id === id) {
      const next = f(s);
      if (next) out.push(next);
    } else out.push(s.stages.length ? { ...s, stages: mapStage(s.stages, id, f) } : s);
  }
  return out;
}

/** Every stage passed through `f`, inside first. */
export function mapAllStages(stages: readonly Stage[], f: (s: Stage) => Stage): Stage[] {
  return stages.map((s) => f({ ...s, stages: mapAllStages(s.stages, f) }));
}
