import type { BoardDoc } from '../board/model';
import { flatStages, type GameEnd, type Stage } from './model';

/**
 * Stages and game-end conditions as the panels see them: plain data that can be sent to a
 * panel in a window of its own.
 */
export interface TimeView {
  /** The stage tree, whole. */
  stages: Stage[];
  /** Every stage, depth first, with its depth and the stage it is inside: for the tree and pickers. */
  list: { id: string; name: string; depth: number; parent: string | null }[];
  gameEnds: GameEnd[];
  /** stages.json could not be read: it is kept as it is and nothing here can change. */
  kept: boolean;
}

export function timeView(doc: BoardDoc): TimeView {
  return {
    stages: doc.stages,
    list: flatStages(doc.stages).map((x) => ({ id: x.stage.id, name: x.stage.name, depth: x.depth, parent: x.parent?.id ?? null })),
    gameEnds: doc.gameEnds,
    kept: doc.stagesKept,
  };
}
