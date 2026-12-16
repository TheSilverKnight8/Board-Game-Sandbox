import { expect, test } from '@playwright/test';
import { readBoard, writeBoard } from '../src/lib/board/files';
import { emptyBoard, type BoardDoc } from '../src/lib/board/model';
import { applyOp, type BoardOp } from '../src/lib/board/ops';
import { bytesToText } from '../src/lib/platform/bytes';
import { defaultPlayers } from '../src/lib/things/model';
import { act, actorOf, dropLater, endAction, endTurn, pass, startGame, stepTo, undoChange, type Request } from '../src/lib/engine/game';
import { nextRandom, seedRng } from '../src/lib/engine/random';
import { stateFor, seenBy } from '../src/lib/engine/view';
import type { Game } from '../src/lib/engine/types';
import type { World } from '../src/lib/engine/world';

// The engine on its own (Stage 4): a made-up game, "Harbour Run", played by hand.

function run(doc: BoardDoc, ...ops: BoardOp[]): BoardDoc {
  for (const op of ops) {
    const r = applyOp(doc, op);
    doc = r.doc;
  }
  return doc;
}

/**
 * A shared market with a deck (shuffled at the start), a discard pile and a bank of
 * coins, and a player area for each seat with a hand and a purse. The deck deals into
 * the player areas one way; hands play onto the discard pile; purses trade with the bank.
 */
function harbour(extra: BoardOp[] = []): BoardDoc {
  return run(
    emptyBoard(),
    { op: 'add-zone', name: 'Market', rect: { x: 0, y: 0, w: 300, h: 150 } },
    { op: 'add-node', anchor: { at: 'free', pos: [50, 50] } },
    { op: 'add-node', anchor: { at: 'free', pos: [150, 50] } },
    { op: 'add-node', anchor: { at: 'free', pos: [250, 50] } },
    { op: 'set-nodes', ids: ['node.market_1'], name: 'Deck' },
    { op: 'set-nodes', ids: ['node.market_2'], name: 'Discard' },
    { op: 'set-nodes', ids: ['node.market_3'], name: 'Bank' },
    { op: 'add-zone', name: 'Player area', rect: { x: 0, y: 200, w: 200, h: 100 } },
    { op: 'set-zone', id: 'zone.player_area', perSeat: true },
    { op: 'add-node', anchor: { at: 'free', pos: [50, 250] } },
    { op: 'add-node', anchor: { at: 'free', pos: [150, 250] } },
    { op: 'set-nodes', ids: ['node.player_area_1'], name: 'Hand' },
    { op: 'set-nodes', ids: ['node.player_area_2'], name: 'Purse' },
    { op: 'add-type', kind: 'node', name: 'Pile' },
    { op: 'set-type', id: 'node_type.pile', shuffle: true },
    { op: 'add-type', kind: 'node', name: 'Fan' },
    { op: 'set-type', id: 'node_type.fan', holds: 'hand' },
    { op: 'set-nodes', ids: ['node.market_1'], type: 'node_type.pile' },
    { op: 'set-nodes', ids: ['node.player_area_1'], type: 'node_type.fan' },
    { op: 'add-type', kind: 'channel', name: 'Deal' },
    { op: 'set-type', id: 'channel_type.deal', direction: 'one_way' },
    { op: 'add-channel', from: 'node.market_1', to: 'zone.player_area', type: 'channel_type.deal' },
    { op: 'add-channel', from: 'node.player_area_1', to: 'node.market_2' },
    { op: 'add-channel', from: 'node.player_area_2', to: 'node.market_3' },
    { op: 'add-template', kind: 'kind.card', name: 'Harbour card' },
    { op: 'add-component', template: 'template.harbour_card', name: 'Gull' },
    { op: 'add-component', template: 'template.harbour_card', name: 'Crab' },
    { op: 'set-component', id: 'card.gull', copies: 3 },
    { op: 'set-component', id: 'card.crab', copies: 2 },
    { op: 'add-template', kind: 'kind.die', name: 'Die' },
    { op: 'add-component', template: 'template.die', name: 'Die' },
    { op: 'add-resource', name: 'Coins' },
    { op: 'add-start', node: 'node.market_1', thing: { template: 'template.harbour_card', face: 'back', owner: null } },
    { op: 'add-start', node: 'node.market_2', thing: { component: 'die.die', copies: 1, face: null, owner: null } },
    { op: 'set-start', node: 'node.market_3', resources: { 'resource.coins': 20 } },
    { op: 'set-start', node: 'node.player_area_2', resources: { 'resource.coins': 3 } },
    { op: 'set-limit', node: 'node.player_area_2', resource: 'resource.coins', limit: { min: 0, max: null } },
    ...extra,
  );
}

/** A round going around the seats until the game ends; each turn is two actions. */
const ROUNDS: BoardOp[] = [
  { op: 'add-stage', parent: null, name: 'Round' },
  { op: 'set-stage', id: 'stage.round', end: { by: 'actions', count: 2 } },
];

function play(doc: BoardDoc, seats = 2, seed = '1234') {
  return startGame(doc, defaultPlayers(), seats, seed);
}

function does(w: World, g: Game, seat: number, ...reqs: Request[]): Game {
  for (const r of reqs) g = act(w, g, r, seat, false);
  return endAction(w, g);
}

const state = (g: Game) => g.steps[g.cursor].state;
const lines = (g: Game) => g.steps.flatMap((s) => s.entries.map((e) => e.note));

test('a playtest is set up from the starting setup: every copy its own thing, per-seat copies, counts, a seeded shuffle', () => {
  const { game, warnings } = play(harbour());
  const s = state(game);
  expect(warnings).toEqual([]);
  expect(Object.keys(s.things).sort()).toEqual(['card.crab#1', 'card.crab#2', 'card.gull#1', 'card.gull#2', 'card.gull#3', 'die.die#1']);
  expect(s.places['node.market_1']).toHaveLength(5);
  expect(s.places['node.player_area_1@1']).toEqual([]);
  expect(s.places['node.player_area_1@2']).toEqual([]);
  expect(s.counts['node.player_area_2@2']).toEqual({ 'resource.coins': 3 });
  expect(s.counts['node.market_3']).toEqual({ 'resource.coins': 20 });
  expect(game.steps[0].entries[1].note).toBe('Shuffled at the start: Deck.');
  // The same seed shuffles the same way; another seed (almost always) does not.
  expect(state(play(harbour()).game).places['node.market_1']).toEqual(s.places['node.market_1']);
  const orders = new Set(['1', '2', '3', '4', '5'].map((seed) => state(play(harbour(), 2, seed).game).places['node.market_1'].join()));
  expect(orders.size).toBeGreaterThan(1);
  // The generator gives what the published sfc32 gives for this state.
  expect(nextRandom([1, 2, 3, 4]).value).toBeCloseTo(7 / 4294967296, 15);
  expect(seedRng('apples')).toEqual(seedRng('apples'));
});

test('moves follow channels and their direction; free move lifts that; bags and stacks give their own things', () => {
  const { game, world: w } = play(harbour());
  const top = state(game).places['node.market_1'][0];
  // Dealing runs from the deck into a player area, not back.
  let g = act(w, game, { kind: 'draw', from: 'node.market_1', to: 'node.player_area_1@1' }, 1, false);
  expect(g.draft!.states.at(-1)!.places['node.player_area_1@1']).toEqual([top]);
  expect(() => act(w, g, { kind: 'move', thing: top, to: 'node.market_1' }, 1, false)).toThrow('runs one way only');
  // No channel joins the purse to the deck; free move goes anyway.
  const second = g.draft!.states.at(-1)!.places['node.market_1'][0];
  expect(() => act(w, g, { kind: 'draw', from: 'node.market_1', to: 'node.player_area_2@1' }, 1, false)).not.toThrow();
  expect(() => act(w, g, { kind: 'move', thing: top, to: 'node.player_area_2@1' }, 1, false)).toThrow('No channel joins Hand (Player 1) to Purse (Player 1)');
  g = act(w, g, { kind: 'move', thing: top, to: 'node.player_area_2@1' }, 1, true);
  // Only the top of a stack comes off it, unless free.
  const third = g.draft!.states.at(-1)!.places['node.market_1'][1];
  expect(() => act(w, g, { kind: 'move', thing: third, to: 'node.player_area_1@1' }, 1, false)).toThrow('Only the top of a stack');
  expect(second).not.toBe(third);
  g = undoChange(g);
  expect(g.draft!.changes).toHaveLength(1);
});

test('drawing into a seat’s area makes it that seat’s; its owner sees its front, the others its back', () => {
  const { game, world: w } = play(harbour());
  const top = state(game).places['node.market_1'][0];
  const g = does(w, game, 1, { kind: 'draw', from: 'node.market_1', to: 'node.player_area_1@1' });
  const s = state(g);
  expect(s.things[top].owner).toBe(1);
  expect(s.things[top].face).toBe('back');
  expect(seenBy(w, s, top, 1)).toMatchObject({ component: s.things[top].component, face: 'front', faceDown: true });
  expect(seenBy(w, s, top, 2)).toMatchObject({ id: null, component: null, face: 'back' });
  expect(seenBy(w, s, top, 'all').face).toBe('front');
  // Turned face up and played to the discard pile, everyone sees it, and it stays Player 1's.
  let g2 = act(w, g, { kind: 'flip', thing: top }, 1, false);
  g2 = act(w, g2, { kind: 'move', thing: top, to: 'node.market_2' }, 1, false);
  g2 = endAction(w, g2);
  const s2 = state(g2);
  expect(s2.things[top].owner).toBe(1);
  expect(seenBy(w, s2, top, 2)).toMatchObject({ component: s2.things[top].component, face: 'front' });
});

test('turns go around: only the seat whose turn it is acts, and a turn of two actions hands on', () => {
  const { game, world: w } = play(harbour(ROUNDS));
  expect(actorOf(w, state(game))).toEqual({ seat: 1, role: 'turn' });
  expect(() => act(w, game, { kind: 'shuffle', place: 'node.market_1' }, 2, false)).toThrow('It is Player 1’s turn');
  let g = does(w, game, 1, { kind: 'shuffle', place: 'node.market_1' });
  expect(actorOf(w, state(g))!.seat).toBe(1);
  g = does(w, g, 1, { kind: 'roll', thing: 'die.die#1' });
  expect(actorOf(w, state(g))!.seat).toBe(2);
  expect(lines(g)).toContain('Player 2’s turn in Round.');
  // The stage ends turns by itself, so End turn needs free move.
  expect(() => endTurn(w, g, 2, false)).toThrow('ends turns by itself');
  g = endTurn(w, g, 2, true);
  expect(lines(g)).toContain('Round ends.');
  expect(lines(g).filter((l) => l === 'Round (run 2) begins.')).toHaveLength(1);
});

test('counts keep inside limits; a forced roll and a forced draw are marked', () => {
  const { game, world: w } = play(harbour(ROUNDS));
  expect(() => act(w, game, { kind: 'transfer', resource: 'resource.coins', from: 'node.player_area_2@1', to: 'node.market_3', amount: 4 }, 1, false)).toThrow('cannot have less than 0 Coins');
  let g = act(w, game, { kind: 'roll', thing: 'die.die#1', forced: '6' }, 1, false);
  const pick = state(game).places['node.market_1'][3];
  g = act(w, g, { kind: 'draw', from: 'node.market_1', to: 'node.player_area_1@1', forced: pick }, 1, false);
  g = endAction(w, g);
  expect(state(g).things['die.die#1'].face).toBe('6');
  expect(state(g).places['node.player_area_1@1']).toEqual([pick]);
  const action = g.steps[1].entries[0];
  expect(action.changes.map((c) => ('how' in c ? c.how : c.kind))).toEqual(['forced', 'forced']);
});

test('the same seed and the same actions give the same rolls; stepping back and playing on drops what came after', () => {
  const rolls = (seed: string) => {
    const { game, world: w } = play(harbour(), 2, seed);
    let g = game;
    const out: string[] = [];
    for (let i = 0; i < 6; i++) {
      g = does(w, g, 1, { kind: 'roll', thing: 'die.die#1' });
      out.push(state(g).things['die.die#1'].face);
    }
    return { out, g, w };
  };
  const a = rolls('77');
  expect(rolls('77').out).toEqual(a.out);
  expect(a.g.steps).toHaveLength(7);
  let g = stepTo(a.g, 3);
  expect(state(g).things['die.die#1'].face).toBe(a.out[2]);
  g = dropLater(g);
  g = does(a.w, g, 1, { kind: 'flip', thing: 'die.die#1', face: '1' });
  expect(g.steps).toHaveLength(5);
});

test('a response window: the action waits, a response that comes first can make part of it no longer fit', () => {
  const { game, world: w } = play(harbour([...ROUNDS, { op: 'set-stage', id: 'stage.round', responses: true }]));
  const top = state(game).places['node.market_1'][0];
  // Player 1 deals the top card to Player 2: it waits for Player 2's response.
  let g = does(w, game, 1, { kind: 'draw', from: 'node.market_1', to: 'node.player_area_1@2' });
  expect(state(g).window).toMatchObject({ seat: 1, responders: [2] });
  expect(state(g).where[top]).toBe('node.market_1');
  expect(actorOf(w, state(g))).toEqual({ seat: 2, role: 'response' });
  // Player 2 takes that card first (by free move, as a stand-in for a rule).
  g = act(w, g, { kind: 'move', thing: top, to: 'node.market_2' }, 2, true);
  g = endAction(w, g);
  expect(state(g).window).toBeNull();
  expect(state(g).where[top]).toBe('node.market_2');
  const resolve = g.steps.at(-1)!.entries.find((e) => e.kind === 'resolve')!;
  expect(resolve.skipped).toHaveLength(1);
  expect(resolve.note).toContain('no longer fit');
  // Passing on a response lets the action resolve as it was.
  g = does(w, g, 1, { kind: 'roll', thing: 'die.die#1', forced: '3' });
  g = pass(w, g, 2);
  expect(state(g).things['die.die#1'].face).toBe('3');
});

test('a secret simultaneous stage hides each seat’s changes until every seat is done', () => {
  const { game, world: w } = play(
    harbour([
      { op: 'add-stage', parent: null, name: 'Bid' },
      { op: 'set-stage', id: 'stage.bid', actors: 'simultaneous', secret: true, runs: 1, end: { by: 'actions', count: 1 } },
    ]),
  );
  let g = does(w, game, 1, { kind: 'transfer', resource: 'resource.coins', from: 'node.player_area_2@1', to: 'node.market_3', amount: 2 });
  expect(stateFor(w, g, 1).counts['node.player_area_2@1']['resource.coins']).toBe(1);
  expect(stateFor(w, g, 2).counts['node.player_area_2@1']['resource.coins']).toBe(3);
  expect(stateFor(w, g, 'all').counts['node.player_area_2@1']['resource.coins']).toBe(1);
  expect(actorOf(w, state(g))!.seat).toBe(2);
  g = does(w, g, 2, { kind: 'transfer', resource: 'resource.coins', from: 'node.player_area_2@2', to: 'node.market_3', amount: 3 });
  expect(lines(g)).toContain('Every seat’s actions are revealed.');
  expect(state(g).counts['node.market_3']['resource.coins']).toBe(25);
  expect(state(g).over?.text).toBe('The stages have all run, and no condition ended the game.');
});

test('stages inside a turn take its seat; a dynamic order moves the first seat on each run', () => {
  const { game, world: w } = play(
    harbour([
      { op: 'add-stage', parent: null, name: 'Turn' },
      { op: 'set-stage', id: 'stage.turn', actors: 'dynamic', order: 'rotate', runs: 2 },
      { op: 'add-stage', parent: 'stage.turn', name: 'Actions' },
      { op: 'set-stage', id: 'stage.actions', end: { by: 'actions', count: 1 } },
      { op: 'add-stage', parent: 'stage.turn', name: 'Upkeep' },
      { op: 'set-stage', id: 'stage.upkeep', actors: 'automatic' },
    ]),
    3,
  );
  const order: number[] = [];
  let g = game;
  for (let i = 0; i < 6; i++) {
    const seat = actorOf(w, state(g))!.seat!;
    order.push(seat);
    g = does(w, g, seat, { kind: 'shuffle', place: 'node.market_1' });
  }
  expect(order).toEqual([1, 2, 3, 2, 3, 1]);
  expect(lines(g)).toContain('Upkeep is automatic: nothing happens in it until rules are written (Stage 5).');
});

test('game-end conditions: a count reached wins, a seat out is skipped, the last seat left wins', () => {
  const doc = harbour([
    ...ROUNDS,
    { op: 'set-stage', id: 'stage.round', end: { by: 'actions', count: 1 } },
    { op: 'add-game-end', name: 'Rich' },
    { op: 'set-game-end', id: 'game_end.rich', node: 'node.player_area_2', resource: 'resource.coins', value: 5 },
    { op: 'add-game-end', name: 'Broke' },
    { op: 'set-game-end', id: 'game_end.broke', node: 'node.player_area_2', resource: 'resource.coins', compare: 'at_most', value: 0, outcome: 'seat_out' },
    { op: 'add-game-end', name: 'Last one' },
    { op: 'set-game-end', id: 'game_end.last_one', kind: 'one_left' },
  ]);
  const { game, world: w } = play(doc, 3);
  let g = does(w, game, 1, { kind: 'transfer', resource: 'resource.coins', from: 'node.market_3', to: 'node.player_area_2@1', amount: 2 });
  expect(state(g).over).toMatchObject({ winners: [1], by: 'game_end.rich' });
  expect(() => act(w, g, { kind: 'shuffle', place: 'node.market_1' }, 2, false)).toThrow('The game is over');

  const p = play(doc, 3);
  g = does(p.world, p.game, 1, { kind: 'transfer', resource: 'resource.coins', from: 'node.player_area_2@1', to: 'node.market_3', amount: 3 });
  expect(state(g).out).toEqual([1]);
  g = does(p.world, g, 2, { kind: 'transfer', resource: 'resource.coins', from: 'node.player_area_2@2', to: 'node.market_3', amount: 3 });
  expect(state(g).over).toMatchObject({ winners: [3], by: 'game_end.last_one' });
});

test('the same position coming up again ends the game with no winner; a round limit ends it at the stage’s end', () => {
  const doc = harbour([
    ...ROUNDS,
    { op: 'set-stage', id: 'stage.round', end: { by: 'actions', count: 1 } },
    { op: 'add-game-end', name: 'Repeated' },
    { op: 'set-game-end', id: 'game_end.repeated', kind: 'repeat', value: 3, outcome: 'draw' },
  ]);
  // Each seat takes a coin, then gives it back: after four actions the start comes up again, after eight a third time.
  const cycle = play(doc, 2);
  let h = cycle.game;
  for (let i = 0; i < 8 && !state(h).over; i++) {
    const seat = actorOf(cycle.world, state(h))!.seat!;
    const give = i % 4 < 2;
    h = does(cycle.world, h, seat, { kind: 'transfer', resource: 'resource.coins', from: give ? 'node.market_3' : `node.player_area_2@${seat}`, to: give ? `node.player_area_2@${seat}` : 'node.market_3', amount: 1 });
  }
  expect(state(h).over).toMatchObject({ winners: [], by: 'game_end.repeated' });

  const limited = harbour([
    ...ROUNDS,
    { op: 'set-stage', id: 'stage.round', end: { by: 'actions', count: 1 } },
    { op: 'add-game-end', name: 'Two rounds' },
    { op: 'set-game-end', id: 'game_end.two_rounds', kind: 'stage_runs', stage: 'stage.round', value: 2, outcome: 'highest', scoreNode: 'node.player_area_2', scoreResource: 'resource.coins' },
  ]);
  const r = play(limited, 2);
  let k = r.game;
  for (let i = 0; i < 4; i++) {
    const seat = actorOf(r.world, state(k))!.seat!;
    k = does(r.world, k, seat, { kind: 'transfer', resource: 'resource.coins', from: 'node.market_3', to: `node.player_area_2@${seat}`, amount: seat });
  }
  expect(state(k).over).toMatchObject({ winners: [2], by: 'game_end.two_rounds' });
});

test('a stage that ends when every seat has passed goes around until all have; stages that never let anyone act stop', () => {
  const { game, world: w } = play(
    harbour([
      { op: 'add-stage', parent: null, name: 'Market day' },
      { op: 'set-stage', id: 'stage.market_day', runs: 1, end: { by: 'passed', count: 1 } },
    ]),
    3,
  );
  let g = pass(w, game, 1);
  g = does(w, g, 2, { kind: 'shuffle', place: 'node.market_1' });
  g = pass(w, g, 3);
  expect(actorOf(w, state(g))!.seat).toBe(2);
  g = pass(w, g, 2);
  expect(state(g).over?.text).toBe('The stages have all run, and no condition ended the game.');

  const idle = play(harbour([{ op: 'add-stage', parent: null, name: 'Tide' }, { op: 'set-stage', id: 'stage.tide', actors: 'automatic' }]));
  expect(state(idle.game).over?.text).toBe('The stages go round with no one acting, so the playtest stops here.');
});

test('stages and game-end conditions are saved in stages.json, renamed and cleared with what they name', () => {
  let doc = harbour([
    ...ROUNDS,
    { op: 'add-stage', parent: 'stage.round', name: 'Draw' },
    { op: 'set-stage', id: 'stage.round', actors: 'dynamic', order: 'track', track: ['node.market_2'], marker: 'die.die' },
    { op: 'add-game-end', name: 'Rich' },
    { op: 'set-game-end', id: 'game_end.rich', node: 'node.player_area_2', resource: 'resource.coins', check: 'stage.round' },
  ]);
  const files = writeBoard(new Map(), doc, new Set());
  const text = bytesToText(files.get('stages.json')!);
  expect(JSON.parse(text)).toEqual({
    stages: [
      {
        id: 'stage.round',
        name: 'Round',
        actors: 'dynamic',
        order: 'track',
        track: ['node.market_2'],
        marker: 'die.die',
        runs: 'until_game_ends',
        end: { by: 'actions', count: 2 },
        stages: [{ id: 'stage.draw', name: 'Draw', actors: 'above', runs: 1, end: { by: 'choice' } }],
      },
    ],
    game_end: [{ id: 'game_end.rich', name: 'Rich', kind: 'count', node: 'node.player_area_2', resource: 'resource.coins', compare: 'at_least', value: 10, check: 'stage.round', outcome: 'seat_wins' }],
  });
  expect(bytesToText(files.get('types/node/pile.json')!)).toContain('"shuffle": true');
  const back = readBoard(files);
  expect(back.broken).toEqual([]);
  expect(back.doc.stages).toEqual(doc.stages);
  expect(back.doc.gameEnds).toEqual(doc.gameEnds);
  expect(writeBoard(files, back.doc, new Set())).toEqual(files);

  doc = run(doc, { op: 'rename', from: 'stage.round', to: 'stage.season' }, { op: 'delete', ids: ['node.market_2'] });
  expect(doc.gameEnds[0].check).toBe('stage.season');
  expect(doc.stages[0].track).toEqual([]);
  doc = run(doc, { op: 'delete-stage', id: 'stage.season' });
  expect(doc.stages).toEqual([]);
  expect(doc.gameEnds[0].check).toBeNull();
  expect(() => applyOp(doc, { op: 'add-stage', parent: 'stage.nope' })).toThrow();
  expect(() => applyOp(run(doc, { op: 'add-stage', parent: null, name: 'Top' }), { op: 'set-stage', id: 'stage.top', actors: 'above' })).toThrow('no stage above');
  expect(() => applyOp(doc, { op: 'add-kind', name: 'Game end' })).toThrow('cannot be a kind');

  // A project with no stages writes no stages.json.
  expect(writeBoard(new Map(), harbour(), new Set()).has('stages.json')).toBe(false);
  // A stages.json that cannot be read is kept, and the stages cannot be changed.
  const broken = new Map(files);
  broken.set('stages.json', new TextEncoder().encode('{ not json'));
  const kept = readBoard(broken);
  expect(kept.broken.map((b) => b.path)).toContain('stages.json');
  expect(writeBoard(broken, kept.doc, new Set(['stages.json'])).get('stages.json')).toEqual(broken.get('stages.json'));
  expect(() => applyOp(kept.doc, { op: 'add-stage', parent: null })).toThrow('could not be read');
});
