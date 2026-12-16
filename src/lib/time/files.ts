import { Bad, arr, id, num, obj, optId, parse, str } from '../board/read';
import { isValidId } from '../project/ids';
import {
  ACTORS,
  COMPARES,
  END_BYS,
  END_KINDS,
  ORDERS,
  OUTCOMES,
  findStage,
  flatStages,
  newStageEnd,
  type GameEnd,
  type Stage,
  type StageEnd,
} from './model';

/**
 * How time is kept in the project folder: one file, `stages.json`, next to the manifest,
 * with the stage tree and the game-end conditions. It is written only when there is a
 * stage or a condition, so projects from before Stage 4 stay as they were. Keys are
 * written only where they mean something (a track only for a dynamic order by track).
 */

export const STAGES_FILE = 'stages.json';

/** A stage's or condition's ID field may name a component or a template (a track marker). */
const thingId = (v: unknown, what: string) => {
  const s = str(v, what);
  if (!isValidId(s)) throw new Bad(`${what} (${s}) is not an ID.`);
  return s;
};

function endJson(e: StageEnd) {
  if (e.by === 'actions') return { by: e.by, count: e.count ?? 1 };
  if (e.by === 'passed') return e.count === null ? { by: e.by } : { by: e.by, count: e.count };
  if (e.by === 'empty') return { by: e.by, node: e.node, resource: e.resource ?? undefined };
  return { by: e.by };
}

function stageJson(s: Stage): Record<string, unknown> {
  const leaf = s.stages.length === 0;
  const acts = s.actors !== 'automatic';
  return {
    id: s.id,
    name: s.name,
    actors: s.actors,
    order: s.actors === 'dynamic' ? s.order : undefined,
    track: s.actors === 'dynamic' && s.order === 'track' ? s.track : undefined,
    marker: s.actors === 'dynamic' && s.order === 'track' && s.marker ? s.marker : undefined,
    secret: s.actors === 'simultaneous' && s.secret ? true : undefined,
    runs: s.runs === null ? 'until_game_ends' : s.runs,
    end: leaf && acts ? endJson(s.end) : undefined,
    responses: s.responses ? true : undefined,
    stages: leaf ? undefined : s.stages.map(stageJson),
  };
}

function gameEndJson(g: GameEnd): Record<string, unknown> {
  const out: Record<string, unknown> = { id: g.id, name: g.name, kind: g.kind };
  if (g.kind === 'count') Object.assign(out, { node: g.node, resource: g.resource, compare: g.compare, value: g.value });
  if (g.kind === 'things') Object.assign(out, { node: g.node, compare: g.compare, value: g.value });
  if (g.kind === 'stage_runs') Object.assign(out, { stage: g.stage, value: g.value });
  if (g.kind === 'repeat') out.value = g.value;
  out.check = g.check ?? 'after_every_action';
  out.outcome = g.outcome;
  if (g.outcome === 'highest' || g.outcome === 'lowest') Object.assign(out, { score_node: g.scoreNode, score_resource: g.scoreResource });
  return out;
}

/** The stages file's content, or null when there is nothing to write. */
export function stagesJson(stages: readonly Stage[], gameEnds: readonly GameEnd[]) {
  if (stages.length === 0 && gameEnds.length === 0) return null;
  return { stages: stages.map(stageJson), game_end: gameEnds.map(gameEndJson) };
}

// ---------------------------------------------------------------------------------
// Reading

function oneOf<T extends string>(v: unknown, list: readonly T[], what: string): T {
  if (typeof v !== 'string' || !list.includes(v as T)) throw new Bad(`${what} (${String(v)}) is not one of ${list.join(', ')}.`);
  return v as T;
}

function count(v: unknown, what: string, min = 1): number {
  const n = num(v, what);
  if (!Number.isInteger(n) || n < min) throw new Bad(`${what} (${n}) is not a whole number of ${min} or more.`);
  return n;
}

function readEnd(v: unknown, what: string): StageEnd {
  if (v === undefined) return newStageEnd();
  const o = obj(v, what);
  const by = oneOf(o.by, END_BYS, `${what}: how it ends`);
  if (by === 'actions') return { ...newStageEnd(), by, count: count(o.count ?? 1, `${what}: actions`) };
  if (by === 'passed') return { ...newStageEnd(), by, count: o.count === undefined || o.count === null ? null : count(o.count, `${what}: actions in a turn`) };
  if (by === 'empty') return { ...newStageEnd(), by, node: optId(o.node, 'node', `${what}: node`), resource: optId(o.resource, 'resource', `${what}: resource`) };
  return { ...newStageEnd(), by };
}

function readStage(v: unknown, top: boolean): Stage {
  const o = obj(v, 'A stage');
  const sid = id(o.id, 'stage', 'A stage ID');
  const actors = oneOf(o.actors ?? 'rotation', ACTORS, `${sid} actors`);
  if (top && actors === 'above') throw new Bad(`${sid} takes the seat of the stage above, but it is at the top.`);
  const runs = o.runs === 'until_game_ends' ? null : count(o.runs ?? 1, `${sid} runs`);
  return {
    id: sid,
    name: str(o.name ?? '', `${sid} name`),
    actors,
    order: oneOf(o.order ?? 'rotate', ORDERS, `${sid} order`),
    track: arr(o.track ?? [], `${sid} track`).map((n) => id(n, 'node', `A node of ${sid}'s track`)),
    marker: o.marker === undefined || o.marker === null ? null : thingId(o.marker, `${sid} marker`),
    secret: o.secret === true,
    runs,
    end: readEnd(o.end, sid),
    responses: o.responses === true,
    stages: arr(o.stages ?? [], `${sid} stages`).map((x) => readStage(x, false)),
  };
}

function readGameEnd(v: unknown, stages: readonly Stage[]): GameEnd {
  const o = obj(v, 'A game-end condition');
  const gid = id(o.id, 'game_end', 'A game-end condition ID');
  const kind = oneOf(o.kind, END_KINDS, `${gid} kind`);
  const outcome = oneOf(o.outcome ?? 'seat_wins', OUTCOMES, `${gid} outcome`);
  const stageRef = (x: unknown, what: string) => {
    const s = optId(x, 'stage', what);
    if (s && !findStage(stages, s)) throw new Bad(`${what} (${s}) is not a stage.`);
    return s;
  };
  return {
    id: gid,
    name: str(o.name ?? '', `${gid} name`),
    kind,
    node: optId(o.node, 'node', `${gid} node`),
    resource: optId(o.resource, 'resource', `${gid} resource`),
    compare: oneOf(o.compare ?? 'at_least', COMPARES, `${gid} compare`),
    value: kind === 'one_left' ? 1 : kind === 'count' ? num(o.value ?? 0, `${gid} value`) : count(o.value ?? 1, `${gid} value`, kind === 'things' ? 0 : kind === 'repeat' ? 2 : 1),
    stage: stageRef(o.stage, `${gid} stage`),
    check: o.check === 'after_every_action' || o.check === undefined || o.check === null ? null : stageRef(o.check, `${gid} check`),
    outcome,
    scoreNode: optId(o.score_node, 'node', `${gid} score node`),
    scoreResource: optId(o.score_resource, 'resource', `${gid} score resource`),
  };
}

export function readStages(text: string): { stages: Stage[]; gameEnds: GameEnd[] } {
  const o = obj(parse(text), 'The file');
  const stages = arr(o.stages ?? [], 'The stages').map((x) => readStage(x, true));
  const seen = new Set<string>();
  for (const { stage } of flatStages(stages)) {
    if (seen.has(stage.id)) throw new Bad(`${stage.id} is listed twice.`);
    seen.add(stage.id);
  }
  const gameEnds = arr(o.game_end ?? [], 'The game-end conditions').map((x) => readGameEnd(x, stages));
  for (const g of gameEnds) {
    if (seen.has(g.id)) throw new Bad(`${g.id} is listed twice.`);
    seen.add(g.id);
  }
  return { stages, gameEnds };
}
