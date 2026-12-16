import { indexOf } from '../board/model';
import { valueWords } from './rules';
import { parsePlace, type Change, type Entry, type Game, type GameState, type Place } from './types';
import { applyChange, misfit, nodeOf, placeName, rebase, seatName, type World } from './world';

/**
 * What each seat sees (SPEC: the engine produces a filtered view per player). Caleb:
 * owners see their own: a seat always sees the front of things it owns, even face down;
 * other seats see the face that is up if its visibility allows, else its back. A thing
 * whose visibility is "no one" shows its face to no seat while it is up, its owner
 * included. Things in a bag are hidden from every seat. The designer's Everything view
 * sees what every seat sees at once.
 */

export type Viewer = number | 'all';

/** A thing as a viewer sees it. `component` is null when the viewer may not know which it is. */
export interface SeenThing {
  id: string | null;
  template: string;
  component: string | null;
  /** The face shown, or null for a plain hidden back (a thing with no face called back). */
  face: string | null;
  owner: number | null;
  /** Its owner sees its front while the others see its back. */
  faceDown: boolean;
}

/** The face called "back", if the template has one: the face a hidden thing shows. */
export function backFace(w: World, template: string): string | null {
  const t = indexOf(w.doc).templates.get(template);
  return t?.faces.find((f) => f.name.toLowerCase() === 'back')?.name ?? null;
}

export function seenBy(w: World, s: GameState, id: string, viewer: Viewer): SeenThing {
  const t = s.things[id];
  const c = w.components.get(t.component);
  const template = c?.template;
  const back = backFace(w, t.template);
  const first = template?.faces[0]?.name ?? t.face;
  const faceDown = back !== null && t.face === back && first !== back;
  const vis = c ? (c.component.visibility ?? c.template.visibility) : 'everyone';
  const known = (face: string, front = false): SeenThing => ({ id, template: t.template, component: t.component, face, owner: t.owner, faceDown: front });
  const hidden: SeenThing = { id: null, template: t.template, component: null, face: back, owner: t.owner, faceDown: false };
  const inBag = nodeOf(w, s.where[id])?.holds === 'bag';
  // `faceDown` is set only when the front is shown in place of the back that lies up.
  if (viewer === 'all') return t.owner !== null && faceDown ? known(first, true) : known(t.face);
  if (inBag) return hidden;
  if (vis === 'no_one') return hidden;
  if (t.owner === viewer) return faceDown ? known(first, true) : known(t.face);
  if (faceDown) return hidden;
  return vis === 'everyone' ? known(t.face) : hidden;
}

/** Whether a viewer may know which thing it is. */
export const knows = (w: World, s: GameState, id: string, viewer: Viewer) => seenBy(w, s, id, viewer).component !== null;

function applyAll(w: World, s: GameState, actions: readonly (readonly Change[])[]): GameState {
  for (const action of actions)
    for (const raw of action) {
      const ch = rebase(s, raw);
      if (!misfit(w, s, ch)) s = applyChange(s, ch);
    }
  return s;
}

/**
 * The state a viewer sees: the step the log is at, with the action being made if it is
 * the viewer's own (or the designer's view), and in a secret stage the viewer's own hidden
 * actions (the designer sees every seat's). While the rules wait for an answer, the game
 * as it was when they asked; a question during an action under way shows that action only
 * to its seat, the seat asked and the designer.
 */
export function stateFor(w: World, game: Game, viewer: Viewer): GameState {
  const p = game.pending;
  if (p) {
    const s = p.state;
    const sealed = Object.keys(s.sealed).map(Number).sort((a, b) => a - b);
    if (p.input.kind !== 'act') return applyAll(w, s, viewer === 'all' ? sealed.flatMap((n) => s.sealed[n]) : (s.sealed[viewer] ?? []));
    const own = p.input.as;
    if (viewer === 'all') return applyAll(w, s, sealed.filter((n) => n !== own).flatMap((n) => s.sealed[n]));
    if (viewer === own || viewer === p.ask.seat) return s;
  }
  const d = game.draft;
  const base = game.steps[game.cursor].state;
  const seats = Object.keys(base.sealed).map(Number).sort((a, b) => a - b);
  if (d && (viewer === 'all' || viewer === d.seat)) {
    const own = d.states[d.states.length - 1];
    if (viewer !== 'all') return own;
    return applyAll(w, own, seats.filter((n) => n !== d.seat).flatMap((n) => base.sealed[n]));
  }
  if (viewer === 'all') return applyAll(w, base, seats.flatMap((n) => base.sealed[n]));
  return applyAll(w, base, base.sealed[viewer] ?? []);
}

// ---------------------------------------------------------------------------------
// The log in words

function thingWords(w: World, s: GameState, id: string, viewer: Viewer): string {
  const seen = seenBy(w, s, id, viewer);
  const t = s.things[id];
  const c = w.components.get(t?.component ?? '');
  if (seen.component === null) {
    const kind = w.doc.templates.find((x) => x.id === t?.template)?.name ?? 'thing';
    return `a ${kind.toLowerCase()}`;
  }
  return `${c?.component.name || t.component} (${id})`;
}

function resourceName(w: World, id: string) {
  return w.doc.resources.find((r) => r.id === id)?.name ?? id;
}

/** A change in words, as a viewer may know it (`s` is the state just after it). */
export function changeWords(w: World, s: GameState, ch: Change, viewer: Viewer): string {
  switch (ch.kind) {
    case 'move': {
      const how = ch.how === 'random' ? ' at random' : ch.how === 'forced' ? ' (chosen: a forced draw)' : '';
      const owner = ch.owner ? `; it is ${seatName(w, ch.owner[1])}’s now` : '';
      const free = ch.free ? ' (free move)' : '';
      if (ch.from === ch.to) return `Moved ${thingWords(w, s, ch.thing, viewer)} within ${placeName(w, ch.to)}${free}.`;
      return `Moved ${thingWords(w, s, ch.thing, viewer)}${how} from ${placeName(w, ch.from)} to ${placeName(w, ch.to)}${owner}${free}.`;
    }
    case 'face': {
      const shown = knows(w, s, ch.thing, viewer);
      const what = thingWords(w, s, ch.thing, viewer);
      if (ch.how === 'flip') return shown ? `Turned ${what} to its ${ch.to} face.` : `Turned ${what} over.`;
      return `Rolled ${what}: ${ch.to}${ch.how === 'forced' ? ' (chosen: a forced roll)' : ''}.`;
    }
    case 'shuffle':
      return `Shuffled ${placeName(w, ch.place)}.`;
    case 'count':
      return `${placeName(w, ch.place)}: ${resourceName(w, ch.resource)} ${ch.from} → ${ch.to}${ch.free ? ' (free move)' : ''}.`;
    case 'transfer':
      return `Moved ${ch.amount} ${resourceName(w, ch.resource)} from ${placeName(w, ch.from)} to ${placeName(w, ch.to)}${ch.free ? ' (free move)' : ''}.`;
    case 'owner':
      return `Gave ${thingWords(w, s, ch.thing, viewer)} to ${ch.to === null ? 'no one' : seatName(w, ch.to)}.`;
    case 'prop':
      return `Set ${valueWords(w, ch.target)}’s ${ch.name.replace(/_/g, ' ')} to ${valueWords(w, ch.to)}.`;
  }
}

/** The lines an entry shows a viewer: its note, then its changes (hidden in a secret stage from the other seats). */
export function entryLines(w: World, s: GameState, e: Entry, viewer: Viewer): string[] {
  if (e.kind === 'sealed' && viewer !== 'all' && viewer !== e.seat) return [e.note];
  const lines = [e.note, ...e.changes.map((c) => changeWords(w, s, c, viewer))];
  if (e.skipped.length) lines.push(...e.skipped.map((c) => `Skipped: ${changeWords(w, s, c, viewer)}`));
  return lines;
}

/** Things at a place, as a viewer sees them, top first. */
export function seenAt(w: World, s: GameState, place: Place, viewer: Viewer): SeenThing[] {
  return (s.places[place] ?? []).map((id) => seenBy(w, s, id, viewer));
}

/** Places for the board: every node, and every seat's copy of nodes in per-seat zones. */
export function seatOfPlace(place: Place): number | null {
  return parsePlace(place).seat;
}
