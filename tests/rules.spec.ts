import { expect, test } from '@playwright/test';
import { readBoard, writeBoard } from '../src/lib/board/files';
import { emptyBoard, type BoardDoc } from '../src/lib/board/model';
import { applyOp, type BoardOp } from '../src/lib/board/ops';
import { textToBytes } from '../src/lib/platform/bytes';
import { defaultPlayers } from '../src/lib/things/model';
import { compile, lineCol } from '../src/lib/lang/program';
import { act, actionsFor, actorOf, answer, endAction, endTurn, pass, pendingChange, setForce, startGame, stepTo, takeAction, undoChange } from '../src/lib/engine/game';
import { changeWords, entryLines, stateFor } from '../src/lib/engine/view';
import type { Game } from '../src/lib/engine/types';
import type { World } from '../src/lib/engine/world';

// The language and the rules in play (Stage 5), with a made-up game, "Harbour Run". A test
// rule may have the shape of a rule from a real game, with made-up names and numbers (Caleb).

function run(doc: BoardDoc, ...ops: BoardOp[]): BoardDoc {
  for (const op of ops) doc = applyOp(doc, op).doc;
  return doc;
}

/** A market with a deck, a discard pile (holding the die) and a bank of coins; each seat has a hand and a purse. One round goes around the seats, two actions a turn. */
function harbour(extra: BoardOp[] = []): BoardDoc {
  return run(
    emptyBoard(),
    { op: 'add-zone', name: 'Market', rect: { x: 0, y: 0, w: 300, h: 150 } },
    { op: 'add-node', anchor: { at: 'free', pos: [50, 50] } },
    { op: 'add-node', anchor: { at: 'free', pos: [150, 50] } },
    { op: 'add-node', anchor: { at: 'free', pos: [250, 50] } },
    { op: 'rename', from: 'node.market_1', to: 'node.deck' },
    { op: 'rename', from: 'node.market_2', to: 'node.discard' },
    { op: 'rename', from: 'node.market_3', to: 'node.bank' },
    { op: 'add-zone', name: 'Player area', rect: { x: 0, y: 200, w: 200, h: 100 } },
    { op: 'set-zone', id: 'zone.player_area', perSeat: true },
    { op: 'add-node', anchor: { at: 'free', pos: [50, 250] } },
    { op: 'add-node', anchor: { at: 'free', pos: [150, 250] } },
    { op: 'rename', from: 'node.player_area_1', to: 'node.hand' },
    { op: 'rename', from: 'node.player_area_2', to: 'node.purse' },
    { op: 'add-template', kind: 'kind.card', name: 'Harbour card' },
    { op: 'add-field', template: 'template.harbour_card', name: 'Cost', type: 'number' },
    { op: 'add-component', template: 'template.harbour_card', name: 'Gull' },
    { op: 'add-component', template: 'template.harbour_card', name: 'Crab' },
    { op: 'set-component', id: 'card.gull', copies: 3 },
    { op: 'set-component', id: 'card.crab', copies: 2 },
    { op: 'add-template', kind: 'kind.die', name: 'Die' },
    { op: 'add-component', template: 'template.die', name: 'Die' },
    { op: 'add-resource', name: 'Coins' },
    { op: 'add-start', node: 'node.deck', thing: { template: 'template.harbour_card', face: 'back', owner: null } },
    { op: 'add-start', node: 'node.discard', thing: { component: 'die.die', copies: 1, face: null, owner: null } },
    { op: 'set-start', node: 'node.bank', resources: { 'resource.coins': 20 } },
    { op: 'set-start', node: 'node.purse', resources: { 'resource.coins': 3 } },
    { op: 'add-stage', parent: null, name: 'Round' },
    { op: 'set-stage', id: 'stage.round', end: { by: 'actions', count: 2 } },
    ...extra,
  );
}

function withRules(doc: BoardDoc, files: Record<string, string>): BoardDoc {
  return { ...doc, rules: Object.entries(files).map(([path, text]) => ({ path, text })) };
}

function play(doc: BoardDoc, seats = 2, seed = 'abc') {
  return startGame(doc, defaultPlayers(), seats, seed);
}

const state = (g: Game) => g.steps[g.cursor].state;
const lines = (w: World, g: Game) => g.steps.flatMap((st) => st.entries.flatMap((e) => entryLines(w, st.state, e, 'all')));
const problems = (doc: BoardDoc) =>
  compile(doc, doc.rules).files.flatMap((f) =>
    f.problems.map((p) => {
      const { line, col } = lineCol(f.text, p.from);
      return `${f.path}:${line}:${col} ${p.message}`;
    }),
  );
const die = (g: Game) => state(g).places['node.discard'].find((t) => t.startsWith('die.'))!;

/** Deals two cards to each seat at the start; a roll makes the roller give up a card and gain fame; two fame wins. */
const HARBOUR_RULES = `property Player.fame: Number = 0

on start(game):
    for each p in players:
        draw(node.deck, p.hand, 2)
    note "Dealt."

before move(t: Card, source, target):
    if target == node.bank:
        refuse "Cards do not go in the bank."

on roll(dice):
    if total(dice) >= 1:
        ask actor "Give up a card" choose 1 from actor.hand.things
        move chosen to node.discard
        actor.fame += 1
        if actor.fame >= 2:
            win [actor]

action collect if count(actor.hand.things) > 0:
    remove 1 resource.coins from node.bank
    add 1 resource.coins to actor.purse
`;

test('rules files are written and read with the design; one that is not text is kept as it is', () => {
  const doc = withRules(harbour(), { 'rules/game.rules': HARBOUR_RULES, 'rules/stage/round.rules': 'on start(self):\n    note "A round."\n' });
  const files = writeBoard(new Map(), doc, new Set());
  expect(new TextDecoder().decode(files.get('rules/game.rules'))).toBe(HARBOUR_RULES);
  expect(files.has('rules/stage/round.rules')).toBe(true);
  expect(readBoard(files).doc.rules).toEqual(doc.rules);
  // Bytes that are not UTF-8 text are kept, and the file is listed as one that cannot be read.
  files.set('rules/odd.rules', new Uint8Array([0xff, 0xfe, 0x00, 0x41]));
  files.set('rules/notes.txt', textToBytes('Not a rules file.'));
  const back = readBoard(files);
  expect(back.doc.rules.map((r) => r.path)).toEqual(['rules/game.rules', 'rules/stage/round.rules']);
  expect(back.broken.map((b) => b.path)).toEqual(['rules/odd.rules']);
});

test('the checker gives each problem its line and column, in plain words', () => {
  const doc = withRules(harbour(), {
    'rules/game.rules': `on start(game):
    note node.hand
    note chosen
    move = 2
    Total = 1
    for each c in node.deck.things:
        note c.cost
        note c.speed
    refuse "no"

action buy if count(actor.hand.things) < "three":
    pass
`,
    'rules/stage/gone.rules': 'on start(self):\n    pass\n',
  });
  expect(problems(doc)).toEqual([
    'rules/game.rules:2:10 node.hand is in a per-seat zone, so each seat has its own: write p.hand for a player p.',
    'rules/game.rules:3:10 chosen is what an ask got, and no ask comes before it here.',
    'rules/game.rules:4:5 move is a keyword, so it cannot be a name; choose another.',
    'rules/game.rules:5:5 Total: names are lowercase, with underscores between words (capitals are for types).',
    'rules/game.rules:8:16 A thing has no speed.',
    'rules/game.rules:9:5 refuse belongs in a before rule: only an event that has not yet happened can be refused.',
    'rules/game.rules:11:42 < compares numbers; this is text.',
    'rules/stage/gone.rules:1:1 There is no stage.gone, so these rules are written on nothing. Rename the file, or make stage.gone.',
  ]);
  expect(problems(withRules(harbour(), { 'rules/game.rules': HARBOUR_RULES }))).toEqual([]);
});

test('renames reach the rules: IDs, short names, fields and the files written on things; deletes take those files away', () => {
  const text = `on start(game):
    for each p in players:
        draw(node.deck, p.hand, 2)
        note "p.hand stays as written here"   # and node.hand here
    note node.bank.coins
    for each c in node.deck.things:
        if c is Card and c.cost > 1:
            note c.name
`;
  let doc = withRules(harbour(), { 'rules/game.rules': text, 'rules/stage/round.rules': 'on start(self):\n    note "go"\n' });
  doc = run(
    doc,
    { op: 'rename', from: 'node.hand', to: 'node.cards' },
    { op: 'rename', from: 'resource.coins', to: 'resource.gold' },
    { op: 'rename', from: 'stage.round', to: 'stage.turns' },
    { op: 'set-field', template: 'template.harbour_card', key: 'cost', newKey: 'price' },
  );
  expect(doc.rules.map((r) => r.path)).toEqual(['rules/game.rules', 'rules/stage/turns.rules']);
  expect(doc.rules[0].text).toBe(`on start(game):
    for each p in players:
        draw(node.deck, p.cards, 2)
        note "p.hand stays as written here"   # and node.hand here
    note node.bank.gold
    for each c in node.deck.things:
        if c is Card and c.price > 1:
            note c.name
`);
  expect(problems(doc)).toEqual([]);
  doc = run(doc, { op: 'delete-stage', id: 'stage.turns' });
  expect(doc.rules.map((r) => r.path)).toEqual(['rules/game.rules']);
});

test('a game with rules: dealt at the start, a move refused, a question answered, a named action, a property, a win', () => {
  const { game, world: w, warnings } = play(withRules(harbour(), { 'rules/game.rules': HARBOUR_RULES }));
  expect(warnings).toEqual([]);
  let g = game;
  expect(state(g).places['node.hand@1']).toHaveLength(2);
  expect(state(g).places['node.hand@2']).toHaveLength(2);
  expect(lines(w, g)).toContain('Dealt.');
  expect(lines(w, g).some((l) => l.startsWith('rules/game.rules line 3: on start'))).toBe(true);

  // The game's own action, offered while its condition holds.
  expect(actionsFor(w, g, 1).map((a) => a.label)).toEqual(['Collect']);
  expect(actionsFor(w, g, 2)).toEqual([]);
  g = takeAction(w, g, 'collect', null, 1);
  expect(state(g).counts['node.purse@1']).toEqual({ 'resource.coins': 4 });
  expect(state(g).counts['node.bank']).toEqual({ 'resource.coins': 19 });

  // A before rule refuses a move, with its reason.
  const card = state(g).places['node.hand@1'][0];
  expect(() => act(w, g, { kind: 'move', thing: card, to: 'node.bank' }, 1, true)).toThrow('Refused by the rules: Cards do not go in the bank.');

  // A roll: the rules ask, and the game waits.
  g = act(w, g, { kind: 'roll', thing: die(g) }, 1, false);
  expect(g.pending?.ask).toMatchObject({ seat: 1, prompt: 'Give up a card', count: 1 });
  expect(g.pending!.ask.options).toEqual(state(g).places['node.hand@1'].map((id) => ({ r: 'thing', id })));
  expect(() => endAction(w, g)).toThrow('The rules are waiting for an answer');
  expect(() => answer(w, g, [0, 1])).toThrow('Choose 1 of the 2.');
  const given = g.pending!.ask.options[1] as { id: string };
  g = answer(w, g, [1]);
  expect(g.pending).toBeNull();
  g = endAction(w, g);
  expect(state(g).where[given.id]).toBe('node.discard');
  expect(state(g).props).toEqual({ 'p:1.fame': 1 });
  // The answer is logged before what the rules did after it.
  const log = lines(w, g);
  expect(log.indexOf('Player 1 answers “Give up a card”.')).toBeLessThan(log.indexOf('rules/game.rules line 12: on roll'));
  expect(actorOf(w, state(g))).toEqual({ seat: 2, role: 'turn' });

  // Two rolls give Player 2 two fame: a win.
  for (let i = 0; i < 2; i++) {
    g = act(w, g, { kind: 'roll', thing: die(g) }, 2, false);
    if (g.pending) g = answer(w, g, [0]);
    g = endAction(w, g);
  }
  expect(state(g).over).toEqual({ winners: [2], text: 'Player 2 wins.', by: 'rules' });
});

test('the same answers give the same game; a question can be taken back with what led to it', () => {
  const { game, world: w } = play(withRules(harbour(), { 'rules/game.rules': HARBOUR_RULES }));
  const roll = (g: Game) => act(w, g, { kind: 'roll', thing: die(g) }, 1, false);
  const once = endAction(w, answer(w, roll(game), [0]));
  const again = endAction(w, answer(w, roll(stepTo(once, 0)), [0]));
  expect(state(again)).toEqual(state(once));
  // While it waits, the board shows the roll, and the roll can be told in words; taking the question back takes the roll back too.
  const asked = roll(game);
  const face = state(once).things[die(game)].face;
  expect(stateFor(w, asked, 1).things[die(game)].face).toBe(face);
  expect(changeWords(w, asked.pending!.state, pendingChange(w, asked)!, 'all')).toBe(`Rolled Die (die.die#1): ${face}.`);
  expect(stateFor(w, asked, 2).things[die(game)].face).toBe(state(game).things[die(game)].face);
  expect(undoChange(asked)).toEqual(game);
});

test('rules written on a template: an action on each of its things, and rules that run for the thing they are about', () => {
  const { game, world: w } = play(
    withRules(harbour(), {
      'rules/game.rules': 'on start(game):\n    for each p in players:\n        draw(node.deck, p.hand, 2)\n',
      'rules/template/harbour_card.rules': `action toss if self in actor.hand.things:
    move self to node.discard
    if count(actor.hand.things) == 0:
        end turn

after move(self, source, target) if target == node.discard:
    add 1 resource.coins to node.bank
`,
    }),
  );
  let g = game;
  const offers = actionsFor(w, g, 1);
  expect(offers.map((o) => [o.label, o.self])).toEqual([
    ['Toss', { r: 'thing', id: 'card.gull#1' }],
    ['Toss', { r: 'thing', id: 'card.gull#2' }],
  ]);
  g = takeAction(w, g, 'toss', offers[0].self, 1);
  g = takeAction(w, g, 'toss', actionsFor(w, g, 1)[0].self, 1);
  // Both cards tossed: the bank gained one for each, and the rule ended the turn.
  expect(state(g).counts['node.bank']).toEqual({ 'resource.coins': 22 });
  expect(actorOf(w, state(g))).toEqual({ seat: 2, role: 'turn' });
  expect(() => takeAction(w, g, 'toss', { r: 'thing', id: 'card.gull#1' }, 2)).toThrow('Toss cannot be taken now.');
  expect(lines(w, g)).toContain('rules/template/harbour_card.rules line 6: after move');
});

test('a loop that never ends and a rule that goes wrong refuse what the player did; forced picks are used in order', () => {
  const { game, world: w } = play(
    withRules(harbour(), {
      'rules/game.rules': `action spin:
    while yes:
        note "round"

action broken:
    move top(actor.purse) to node.deck

action throw:
    roll node.discard.things where it is Die
`,
    }),
  );
  expect(() => takeAction(w, game, 'spin', null, 1)).toThrow('rules/game.rules line 3: The rules took more than 10,000 steps for one thing a player did; a loop may never end.');
  expect(() => takeAction(w, game, 'broken', null, 1)).toThrow('rules/game.rules line 6: This is nothing, not a thing.');
  // A forced face is used by the rules' next roll; the rest wait for the rolls after it.
  const g = takeAction(w, setForce(game, [{ face: '6' }, { face: '2' }]), 'throw', null, 1);
  expect(state(g).things[die(g)].face).toBe('6');
  expect(g.force).toEqual([{ face: '2' }]);
  expect(lines(w, g)).toContain('Rolled Die (die.die#1): 6 (chosen: a forced roll).');
});

test('a turn’s end can be refused; the rules can ask at the start of the game, and set the order seats act in', () => {
  const doc = withRules(harbour([{ op: 'set-stage', id: 'stage.round', actors: 'dynamic', order: 'rules', end: { by: 'choice' } }]), {
    'rules/game.rules': `property Player.ready: YesNo = no

on start(game):
    ask random(players) "Who sits out?" choose 1 from players
    stage.round.order = players where it != chosen

before end(t: Turn):
    if not t.player.ready:
        refuse "Get ready first."

action ready:
    actor.ready = yes
`,
  });
  const { game, world: w } = play(doc, 3);
  expect(game.pending?.ask.prompt).toBe('Who sits out?');
  let g = answer(w, game, [2]);
  expect(lines(w, g)).toContain('Player 3 answers “Who sits out?”.');
  expect(state(g).time.at(-1)!.seats).toEqual([1, 2]);
  expect(() => endTurn(w, g, 1, false)).toThrow('The turn does not end: Get ready first.');
  g = takeAction(w, g, 'ready', null, 1);
  g = endTurn(w, g, 1, false);
  expect(actorOf(w, state(g))).toEqual({ seat: 2, role: 'turn' });
});

test('with response windows, and in a secret stage, a move’s on rules run when it takes effect', () => {
  const RULES = `on start(game):
    for each p in players:
        draw(node.deck, p.hand, 2)

on move(t: Card, source, target):
    add 1 resource.coins to node.bank

action shout:
    add 5 resource.coins to node.bank
`;
  const one: BoardOp = { op: 'set-stage', id: 'stage.round', end: { by: 'actions', count: 1 } };
  {
    const { game, world: w } = play(withRules(harbour([one, { op: 'set-stage', id: 'stage.round', responses: true }]), { 'rules/game.rules': RULES }));
    const card = state(game).places['node.hand@1'][0];
    let g = act(w, game, { kind: 'move', thing: card, to: 'node.discard' }, 1, true);
    expect(g.draft!.changes).toHaveLength(1);
    // The deal's four moves each added a coin; this one waits for the window to close.
    g = endAction(w, g);
    expect(state(g).counts['node.bank']).toEqual({ 'resource.coins': 24 });
    g = pass(w, g, 2);
    expect(state(g).counts['node.bank']).toEqual({ 'resource.coins': 25 });
    // A named action waits for responses too; a response is taken at once.
    g = takeAction(w, g, 'shout', null, 2);
    expect(state(g).window?.action).toEqual({ name: 'shout', self: null });
    g = takeAction(w, g, 'shout', null, 1);
    expect(state(g).counts['node.bank']).toEqual({ 'resource.coins': 35 });
    const log = lines(w, g);
    expect(log.indexOf('Player 1 responds: Shout.')).toBeLessThan(log.indexOf('Player 2: Shout.'));
  }
  {
    const { game, world: w } = play(withRules(harbour([one, { op: 'set-stage', id: 'stage.round', actors: 'simultaneous', secret: true }]), { 'rules/game.rules': RULES }));
    let g = act(w, game, { kind: 'move', thing: state(game).places['node.hand@1'][0], to: 'node.discard' }, 1, true);
    g = endAction(w, g);
    expect(state(g).counts['node.bank']).toEqual({ 'resource.coins': 24 });
    expect(() => takeAction(w, g, 'shout', null, 2)).toThrow('Named actions cannot be taken in a secret stage.');
    g = act(w, g, { kind: 'move', thing: state(game).places['node.hand@2'][0], to: 'node.discard' }, 2, true);
    g = endAction(w, g);
    expect(state(g).counts['node.bank']).toEqual({ 'resource.coins': 26 });
  }
});

test('lose puts a seat out and play goes on without it; rules with errors do not run', () => {
  const { game, world: w } = play(withRules(harbour(), { 'rules/game.rules': 'action give_up:\n    lose [actor]\n' }));
  const g = takeAction(w, game, 'give_up', null, 1);
  expect(state(g).out).toEqual([1]);
  expect(lines(w, g)).toContain('Player 1 loses and is out.');
  expect(actorOf(w, state(g))).toEqual({ seat: 2, role: 'turn' });

  const broken = play(withRules(harbour(), { 'rules/game.rules': 'on start(game):\n    note nothing_here\n' }));
  expect(broken.warnings).toEqual(['The rules have 1 error, so this playtest runs without them. The Rules tab shows where.']);
  expect(broken.world.prog).toBeNull();
});
