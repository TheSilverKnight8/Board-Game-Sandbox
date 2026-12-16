import { createElement } from 'react';
import { choose, openDialog } from '../../components/dialogs';
import { PlaytestDialog, type PlaytestAnswer } from '../../components/PlaytestDialog';
import { act, actorOf, dropLater, endAction, endTurn, pass, startGame, stepTo, steppedBack, undoChange, type Request } from '../engine/game';
import { EngineError, type Game, type Place } from '../engine/types';
import type { Viewer } from '../engine/view';
import { app, errorText, log } from '../store';
import { actingSeat, thingAt, type Inspect, type PlaySession } from './view';

/**
 * Playtests in the main window (SPEC: Playtest and debug). A playtest runs on a copy of
 * the design taken when it starts; nothing in it is saved, and the design cannot be
 * changed until it stops.
 */

let playId = 0;

const session = () => app.get().play;

export const playing = () => !!app.get().play;

function update(patch: Partial<PlaySession>) {
  const p = session();
  if (p) app.set({ play: { ...p, ...patch } });
}

export async function startPlaytest() {
  const s = app.get();
  if (!s.project || !s.board || s.play) return;
  const players = s.project.manifest.players;
  const answer = await openDialog<PlaytestAnswer>((close) => createElement(PlaytestDialog, { players, close }));
  if (!answer) return;
  const now = app.get();
  if (!now.project || !now.board || now.play) return;
  let started;
  try {
    started = startGame(now.board, players, answer.seats, answer.seed);
  } catch (e) {
    log('error', `The playtest could not start: ${errorText(e)}`);
    return;
  }
  for (const warning of started.warnings) log('warn', warning);
  app.set({ play: { id: ++playId, game: started.game, world: started.world, viewer: 'all', free: false, cover: null, inspect: null, actAs: 1 } });
  log('ok', `Playtest started with ${answer.seats} seats and the seed ${answer.seed}. Nothing in it is saved; Stop ends it.`);
}

export function stopPlaytest() {
  if (!session()) return;
  app.set({ play: null });
  log('info', 'Playtest stopped. The design is as it was.');
}

/** The seat whose turn it is, or that is responding: null in a game with no stages or once it is over. */
function turnSeat(p: PlaySession, game: Game): number | null {
  const who = actorOf(p.world, game.steps[game.cursor].state);
  return who && who.role !== 'anyone' ? who.seat : null;
}

/**
 * Puts a new game in place. In a seat's view, when play moves on to another seat, the
 * board is covered until the device is passed (Caleb: a pass-the-device screen).
 */
function setGame(game: Game, cover = true) {
  const p = session();
  if (!p) return;
  const before = turnSeat(p, p.game);
  const after = turnSeat(p, game);
  const next = cover && p.viewer !== 'all' && after !== null && after !== before && after !== p.viewer ? after : p.cover;
  app.set({ play: { ...p, game, cover: next } });
}

/** Acting on a step the log has stepped back to: asks first, then drops the later steps (Caleb). */
async function playOn(): Promise<boolean> {
  const p = session();
  if (!p) return false;
  if (!steppedBack(p.game)) return true;
  const later = p.game.steps.length - 1 - p.game.cursor;
  const ok = await choose(
    'Play on from here?',
    `The log is stepped back. Playing on from here drops the ${later} later ${later === 1 ? 'step' : 'steps'}.`,
    [
      { label: 'Cancel', value: false, variant: 'ghost' },
      { label: 'Play on', value: true, variant: 'primary' },
    ],
    false,
  );
  const q = session();
  if (!ok || !q) return false;
  app.set({ play: { ...q, game: dropLater(q.game) } });
  return true;
}

/** Makes a move in the game; what the engine refuses is said in the console. */
async function run(f: (p: PlaySession) => Game): Promise<boolean> {
  if (!session() || !(await playOn())) return false;
  const p = session()!;
  try {
    setGame(f(p));
    return true;
  } catch (e) {
    if (!(e instanceof EngineError)) throw e;
    log('warn', e.message);
    return false;
  }
}

function seatOrThrow(p: PlaySession): number {
  const seat = actingSeat(p);
  if (seat === null) throw new EngineError(p.game.steps[p.game.cursor].state.over ? 'The game is over. Step back through the log, or start again.' : 'No one acts now.');
  return seat;
}

/** A change made by hand: a move, a draw, a flip or a roll, a shuffle or a count. */
export const playRequest = (req: Request) => run((p) => act(p.world, p.game, req, seatOrThrow(p), p.free));
export const playEndAction = () => run((p) => endAction(p.world, p.game));
export const playPass = () => run((p) => pass(p.world, p.game, seatOrThrow(p)));
export const playEndTurn = () => run((p) => endTurn(p.world, p.game, seatOrThrow(p), p.free));

/** Takes back the last change of the action under way. */
export function playTakeBack() {
  const p = session();
  if (p?.game.draft) setGame(undoChange(p.game), false);
}

/** Cmd+Z in a playtest: takes back the last change of the action under way, or else steps back through the log. */
export function playBack() {
  const p = session();
  if (!p) return;
  if (p.game.draft) return playTakeBack();
  if (p.game.cursor > 0) setGame(stepTo(p.game, p.game.cursor - 1), false);
}

export function playForward() {
  const p = session();
  if (p && p.game.cursor < p.game.steps.length - 1) setGame(stepTo(p.game, p.game.cursor + 1), false);
}

export function playStep(cursor: number) {
  const p = session();
  if (!p || cursor === p.game.cursor) return;
  if (p.game.draft?.changes.length) log('info', 'The action under way was taken back.');
  setGame(stepTo(p.game, cursor), false);
}

export const setViewer = (viewer: Viewer) => update({ viewer, cover: null });
export const setFree = (free: boolean) => update({ free });
export const setActAs = (actAs: number) => update({ actAs });
export const setInspect = (inspect: Inspect | null) => update({ inspect });

/** The pass-the-device screen is answered: show the seat it names, or keep the view as it is. */
export function answerCover(take: boolean) {
  const p = session();
  if (!p) return;
  update(take && p.cover !== null ? { viewer: p.cover, cover: null } : { cover: null });
}

// ---------------------------------------------------------------------------------
// From the panels, which may be in windows of their own

export type PlayAction =
  | { do: 'start' }
  | { do: 'stop' }
  | { do: 'viewer'; viewer: Viewer }
  | { do: 'free'; on: boolean }
  | { do: 'act-as'; seat: number }
  | { do: 'cover'; take: boolean }
  | { do: 'end-action' }
  | { do: 'take-back' }
  | { do: 'pass' }
  | { do: 'end-turn' }
  | { do: 'step'; cursor: number }
  | { do: 'back' }
  | { do: 'forward' }
  | { do: 'inspect-place'; place: Place }
  /** The thing the viewer sees at a place's index. */
  | { do: 'inspect-thing'; place: Place; index: number }
  | { do: 'inspect-none' }
  /** The inspected thing: turned (to a face, or to the next), or rolled (a forced roll when `forced` names the face). */
  | { do: 'flip'; face?: string }
  | { do: 'roll'; forced?: string }
  /** The inspected thing, moved to a place. */
  | { do: 'move'; to: Place }
  | { do: 'shuffle'; place: Place }
  | { do: 'count'; place: Place; resource: string; delta: number }
  /** A draw from a place to another: the top, one at random from a bag, or (`index`) the thing at that index, forced. */
  | { do: 'draw'; from: Place; to: Place; index?: number };

export function dispatchPlay(a: PlayAction) {
  const p = session();
  if (a.do === 'start') return void startPlaytest();
  if (!p) return;
  switch (a.do) {
    case 'stop':
      return stopPlaytest();
    case 'viewer':
      return setViewer(a.viewer);
    case 'free':
      return setFree(a.on);
    case 'act-as':
      return setActAs(a.seat);
    case 'cover':
      return answerCover(a.take);
    case 'end-action':
      return void playEndAction();
    case 'take-back':
      return playTakeBack();
    case 'pass':
      return void playPass();
    case 'end-turn':
      return void playEndTurn();
    case 'step':
      return playStep(a.cursor);
    case 'back':
      return playBack();
    case 'forward':
      return playForward();
    case 'inspect-place':
      return setInspect({ kind: 'place', place: a.place });
    case 'inspect-thing': {
      const id = thingAt(p, a.place, a.index);
      return setInspect(id ? { kind: 'thing', id } : { kind: 'place', place: a.place });
    }
    case 'inspect-none':
      return setInspect(null);
    case 'flip':
    case 'roll': {
      if (p.inspect?.kind !== 'thing') return;
      const thing = p.inspect.id;
      return void playRequest(a.do === 'flip' ? { kind: 'flip', thing, face: a.face } : { kind: 'roll', thing, forced: a.forced });
    }
    case 'move':
      if (p.inspect?.kind !== 'thing') return;
      return void playRequest({ kind: 'move', thing: p.inspect.id, to: a.to });
    case 'shuffle':
      return void playRequest({ kind: 'shuffle', place: a.place });
    case 'count':
      return void playRequest({ kind: 'count', place: a.place, resource: a.resource, delta: a.delta });
    case 'draw': {
      const forced = a.index === undefined ? undefined : (thingAt(p, a.from, a.index) ?? undefined);
      return void playRequest({ kind: 'draw', from: a.from, to: a.to, forced });
    }
  }
}
