import { indexOf, type BoardDoc } from '../board/model';
import { Ids, OpError, type OpResult } from '../board/opsBase';
import { dropIds } from '../board/refs';
import {
  ACTORS,
  COMPARES,
  END_BYS,
  END_KINDS,
  ORDERS,
  OUTCOMES,
  findStage,
  flatStages,
  mapStage,
  newGameEnd,
  newStage,
  type Actors,
  type Compare,
  type EndKind,
  type GameEnd,
  type Order,
  type OutcomeKind,
  type Stage,
  type StageEnd,
} from './model';

/**
 * Every change to the stages and the game-end conditions, as data, handed on by the
 * board's `applyOp`. They share the board's undo history.
 */
export type TimeOp =
  | { op: 'add-stage'; parent: string | null; name?: string }
  | {
      op: 'set-stage';
      id: string;
      name?: string;
      actors?: Actors;
      order?: Order;
      track?: string[];
      marker?: string | null;
      secret?: boolean;
      runs?: number | null;
      end?: Partial<StageEnd>;
      responses?: boolean;
    }
  | { op: 'move-stage'; id: string; parent: string | null; index: number }
  | { op: 'delete-stage'; id: string }
  | { op: 'add-game-end'; name?: string }
  | {
      op: 'set-game-end';
      id: string;
      name?: string;
      kind?: EndKind;
      node?: string | null;
      resource?: string | null;
      compare?: Compare;
      value?: number;
      stage?: string | null;
      check?: string | null;
      outcome?: OutcomeKind;
      scoreNode?: string | null;
      scoreResource?: string | null;
    }
  | { op: 'delete-game-end'; id: string };

export const TIME_OPS: ReadonlySet<string> = new Set(['add-stage', 'set-stage', 'move-stage', 'delete-stage', 'add-game-end', 'set-game-end', 'delete-game-end']);

function check(ok: boolean, why: string) {
  if (!ok) throw new OpError(why);
}

const whole = (n: number, min: number) => Number.isInteger(n) && n >= min;

/** The stage a stage is inside, or null at the top. */
export function parentOf(stages: readonly Stage[], id: string): Stage | null {
  return flatStages(stages).find((x) => x.stage.id === id)?.parent ?? null;
}

function stageOrThrow(doc: BoardDoc, id: string): Stage {
  const s = findStage(doc.stages, id);
  if (!s) throw new OpError(`${id} is not a stage.`);
  return s;
}

/** Whether a node is in a per-seat zone, so each seat has its own copy of it. */
export function isSeatNode(doc: BoardDoc, node: string): boolean {
  const e = indexOf(doc).entities.get(node);
  return e?.kind === 'node' && e.zone.perSeat;
}

export function applyTimeOp(doc: BoardDoc, op: TimeOp): OpResult {
  check(!doc.stagesKept, 'stages.json could not be read, so it is kept as it is. Mend or remove it, then open the project again to change the stages.');
  const index = indexOf(doc);
  const isNode = (v: string | null) => v === null || index.entities.get(v)?.kind === 'node';
  const isResource = (v: string | null) => v === null || index.resources.has(v);
  switch (op.op) {
    case 'add-stage': {
      if (op.parent !== null) stageOrThrow(doc, op.parent);
      const name = op.name?.trim() || 'New stage';
      const stage = newStage(new Ids(doc).named('stage', name), name, op.parent === null);
      const stages = op.parent === null ? [...doc.stages, stage] : mapStage(doc.stages, op.parent, (p) => ({ ...p, stages: [...p.stages, stage] }));
      return { doc: { ...doc, stages }, select: [stage.id] };
    }

    case 'set-stage': {
      const s = stageOrThrow(doc, op.id);
      const top = parentOf(doc.stages, op.id) === null;
      if (op.actors !== undefined) {
        check(ACTORS.includes(op.actors), `${op.actors} is not a way of choosing who acts.`);
        check(!(top && op.actors === 'above'), 'A stage at the top has no stage above it to take a seat from.');
      }
      if (op.order !== undefined) check(ORDERS.includes(op.order), `${op.order} is not an order.`);
      if (op.track !== undefined) for (const n of op.track) check(isNode(n), `${n} is not a node.`);
      if (op.marker !== undefined && op.marker !== null) check(index.components.has(op.marker) || index.templates.has(op.marker), `${op.marker} is not a component or a template.`);
      if (op.runs !== undefined && op.runs !== null) check(whole(op.runs, 1), 'How many times it runs is a whole number, 1 or more.');
      let end = s.end;
      if (op.end) {
        end = { ...s.end, ...op.end };
        check(END_BYS.includes(end.by), `${end.by} is not a way for a stage to end.`);
        if (end.by === 'actions') {
          if (op.end.by === 'actions' && op.end.count === undefined && end.count === null) end = { ...end, count: 1 };
          check(end.count !== null && whole(end.count, 1), 'The number of actions is a whole number, 1 or more.');
        }
        if (end.by === 'passed') check(end.count === null || whole(end.count, 1), 'The most actions in a turn is a whole number, 1 or more.');
        check(isNode(end.node), `${end.node} is not a node.`);
        check(isResource(end.resource), `${end.resource} is not a resource.`);
      }
      const next: Stage = {
        ...s,
        ...(op.name !== undefined ? { name: op.name.trim() || s.name } : {}),
        ...(op.actors !== undefined ? { actors: op.actors } : {}),
        ...(op.order !== undefined ? { order: op.order } : {}),
        ...(op.track !== undefined ? { track: op.track } : {}),
        ...(op.marker !== undefined ? { marker: op.marker } : {}),
        ...(op.secret !== undefined ? { secret: op.secret } : {}),
        ...(op.runs !== undefined ? { runs: op.runs } : {}),
        ...(op.responses !== undefined ? { responses: op.responses } : {}),
        end,
      };
      return { doc: { ...doc, stages: mapStage(doc.stages, op.id, () => next) } };
    }

    case 'move-stage': {
      const s = stageOrThrow(doc, op.id);
      if (op.parent !== null) {
        stageOrThrow(doc, op.parent);
        check(op.parent !== op.id && !flatStages(s.stages).some((x) => x.stage.id === op.parent), 'A stage cannot go inside itself.');
      }
      // A stage that goes to the top cannot take the seat of a stage above.
      const moved: Stage = op.parent === null && s.actors === 'above' ? { ...s, actors: 'rotation' } : s;
      const without = mapStage(doc.stages, op.id, () => null);
      const insert = (list: Stage[]) => {
        const i = Math.max(0, Math.min(op.index, list.length));
        return [...list.slice(0, i), moved, ...list.slice(i)];
      };
      const stages = op.parent === null ? insert(without) : mapStage(without, op.parent, (p) => ({ ...p, stages: insert(p.stages) }));
      return {
        doc: { ...doc, stages },
        select: [op.id],
        ...(moved !== s ? { message: `${s.name} is at the top now, so it goes around the seats in a fixed rotation.`, tone: 'info' as const } : {}),
      };
    }

    case 'delete-stage': {
      const s = stageOrThrow(doc, op.id);
      const gone = new Set([s.id, ...flatStages(s.stages).map((x) => x.stage.id)]);
      return { doc: dropIds({ ...doc, stages: mapStage(doc.stages, op.id, () => null) }, gone), select: [] };
    }

    case 'add-game-end': {
      const name = op.name?.trim() || 'Game end';
      const g = newGameEnd(new Ids(doc).named('game_end', name), name);
      return { doc: { ...doc, gameEnds: [...doc.gameEnds, g] }, select: [g.id] };
    }

    case 'set-game-end': {
      const g = doc.gameEnds.find((x) => x.id === op.id);
      if (!g) throw new OpError(`${op.id} is not a game-end condition.`);
      const { op: _op, id: _id, ...patch } = op;
      const next: GameEnd = { ...g, ...patch, name: op.name !== undefined ? op.name.trim() || g.name : g.name };
      check(END_KINDS.includes(next.kind), `${next.kind} is not a kind of condition.`);
      check(COMPARES.includes(next.compare), `${next.compare} is not a comparison.`);
      check(OUTCOMES.includes(next.outcome), `${next.outcome} is not an outcome.`);
      check(isNode(next.node) && isNode(next.scoreNode), 'Choose a node.');
      check(isResource(next.resource) && isResource(next.scoreResource), 'Choose a resource.');
      check(next.stage === null || index.stages.has(next.stage), `${next.stage} is not a stage.`);
      check(next.check === null || index.stages.has(next.check), `${next.check} is not a stage.`);
      if (op.value !== undefined) {
        check(Number.isFinite(op.value), 'The value is a number.');
        if (next.kind === 'things') check(whole(op.value, 0), 'The number of things is a whole number, 0 or more.');
        if (next.kind === 'stage_runs') check(whole(op.value, 1), 'The number of runs is a whole number, 1 or more.');
        if (next.kind === 'repeat') check(whole(op.value, 2), 'A position comes up again at the second time or later: 2 or more.');
      }
      // A kind that counts in whole numbers takes a whole number when it is chosen.
      if (op.kind !== undefined && op.kind !== g.kind) {
        if (next.kind === 'things') next.value = Math.max(0, Math.round(next.value));
        if (next.kind === 'stage_runs') next.value = Math.max(1, Math.round(next.value));
        if (next.kind === 'repeat') next.value = Math.max(2, Math.round(next.value));
      }
      if (next.outcome === 'highest' || next.outcome === 'lowest')
        check(next.scoreNode === null || isSeatNode(doc, next.scoreNode), 'Counts are compared on a node in a per-seat zone, where each seat has its own.');
      return { doc: { ...doc, gameEnds: doc.gameEnds.map((x) => (x.id === op.id ? next : x)) } };
    }

    case 'delete-game-end':
      check(doc.gameEnds.some((x) => x.id === op.id), `${op.id} is not a game-end condition.`);
      return { doc: { ...doc, gameEnds: doc.gameEnds.filter((x) => x.id !== op.id) }, select: [] };
  }
}
