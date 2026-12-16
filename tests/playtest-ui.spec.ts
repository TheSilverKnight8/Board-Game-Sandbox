import { expect, test, type Page } from '@playwright/test';
import { at, editBoard, newProject, readJson, save, start } from './helpers';

// Time and playtest (Stage 4), worked as a person would: stages and game-end conditions in
// the project tree and the properties panel, and a made-up game, "Harbour Run", played by
// hand on the board. Made-up games only.

const root = '/Projects/Island Test';

/**
 * A shared market with a deck (shuffled at the start), a discard pile with a die, and a
 * bank of coins; a player area for each seat with a hand and a purse. The deck deals into
 * the player areas one way; hands play onto the discard pile; purses trade with the bank.
 */
const HARBOUR: Record<string, unknown>[] = [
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
  // A round going around the seats until the game ends; each turn is two actions.
  { op: 'add-stage', parent: null, name: 'Round' },
  { op: 'set-stage', id: 'stage.round', end: { by: 'actions', count: 2 } },
];

async function harbour(page: Page, extra: Record<string, unknown>[] = []) {
  await start(page);
  await newProject(page);
  for (const op of [...HARBOUR, ...extra]) await editBoard(page, op);
  await page.getByTestId('zoom').click();
}

async function playtest(page: Page, seats = 2, seed = '1234') {
  await page.getByRole('button', { name: 'Playtest', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Playtest' });
  await dialog.getByRole('radio', { name: String(seats), exact: true }).click();
  await dialog.getByLabel('Seed').fill(seed);
  await dialog.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByTestId('play-controls')).toBeVisible();
}

/** Drags on the board from one table point to another, both in millimetres; `dy` shifts the start on screen. */
async function dragOn(page: Page, from: [number, number], to: [number, number], dy = 0) {
  const [x0, y0] = await at(page, from);
  const [x1, y1] = await at(page, to);
  await page.mouse.move(x0, y0 + dy);
  await page.mouse.down();
  await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 4 });
  await page.mouse.move(x1, y1, { steps: 4 });
  await page.mouse.up();
}

const status = (page: Page) => page.getByTestId('play-status');
const log = (page: Page) => page.getByTestId('history-log');

/** Where the second seat's copy of the player area lies: beside the zone, as Stage 3 puts it. */
async function copyOffset(page: Page): Promise<[number, number]> {
  return page.evaluate(() => {
    const doc = (window as unknown as { __bgds: { app: { get(): { board: { zones: { rect: { x: number; y: number; w: number } }[] } } } } }).__bgds.app.get().board;
    const z = doc.zones[1];
    return [z.rect.w + 20, 0];
  });
}

test('stages and game-end conditions are made in the project tree, set in properties, and saved in stages.json', async ({ page }) => {
  await start(page);
  await newProject(page);
  await page.getByRole('button', { name: 'Add a stage' }).click();
  await page.getByLabel('Stage name').fill('Round');
  await page.getByLabel('Stage name').press('Enter');
  await expect(page.getByTestId('tree-stage-stage.new_stage')).toContainText('Round');
  // At the top, a stage goes around the seats until the game ends.
  await expect(page.getByLabel('Who acts')).toHaveValue('rotation');
  await expect(page.getByLabel('Who acts').locator('option[value="above"]')).toHaveCount(0);

  // Inside it, a stage takes the seat of the stage above, once (Caleb).
  await page.getByRole('button', { name: 'Add a stage inside' }).click();
  await expect(page.getByLabel('Who acts')).toHaveValue('above');
  await page.getByLabel('A turn ends').selectOption('actions');
  await page.getByLabel('Actions in a turn').fill('2');
  await page.getByLabel('Actions in a turn').press('Enter');

  // Out of its stage, it can take no seat from above, so it goes around in a fixed rotation.
  await page.getByRole('button', { name: 'Out of Round' }).click();
  await expect(page.getByLabel('Who acts')).toHaveValue('rotation');
  await expect(page.getByTestId('console')).toContainText('fixed rotation');
  await page.getByRole('button', { name: 'Into Round' }).click();
  await expect(page.getByText('Inside', { exact: true }).locator('..')).toContainText('Round');

  // A condition: after five rounds, no one wins.
  await page.getByRole('button', { name: 'Add a game-end condition' }).click();
  await expect(page.getByTestId('tree-game-end-game_end.game_end')).toBeVisible();
  await page.getByLabel('Met when').selectOption('stage_runs');
  await page.getByLabel('The stage counted').selectOption('stage.new_stage');
  await page.getByLabel('Times', { exact: true }).fill('5');
  await page.getByLabel('Times', { exact: true }).press('Enter');
  await page.getByLabel('Then', { exact: true }).selectOption('draw');

  await save(page);
  expect(await readJson(page, `${root}/stages.json`)).toEqual({
    stages: [
      {
        id: 'stage.new_stage',
        name: 'Round',
        actors: 'rotation',
        runs: 'until_game_ends',
        end: { by: 'choice' },
        stages: [{ id: 'stage.new_stage_2', name: 'New stage', actors: 'rotation', runs: 1, end: { by: 'actions', count: 2 } }],
      },
    ],
    game_end: [{ id: 'game_end.game_end', name: 'Game end', kind: 'stage_runs', stage: 'stage.new_stage', value: 5, check: 'after_every_action', outcome: 'draw' }],
  });
  expect(await readJson(page, `${root}/manifest.json`)).toMatchObject({ version: 4 });

  // Deleting the stage clears the condition that counted it.
  await page.getByTestId('tree-stage-stage.new_stage').click();
  await page.getByRole('button', { name: 'Delete with the stages inside' }).click();
  await expect(page.getByTestId('tree-group-stages')).toContainText('0');
  await page.getByTestId('tree-game-end-game_end.game_end').click();
  await expect(page.getByLabel('The stage counted')).toHaveValue('');
});

test('a node type, or a node, can be shuffled at the start', async ({ page }) => {
  await harbour(page);
  await page.getByTestId('tree-type-node_type.fan').click();
  await page.getByText('Shuffled at the start').click();
  // A node's own setting can differ from its type's: the discard pile says in order.
  await page.getByTestId('tree-zone-zone.market').click();
  const [x, y] = await at(page, [150, 50]);
  await page.mouse.click(x, y);
  await expect(page.getByRole('heading', { name: 'Node' })).toBeVisible();
  await page.getByRole('radio', { name: 'In order', exact: true }).click();
  await save(page);
  expect(await readJson(page, `${root}/types/node/fan.json`)).toMatchObject({ id: 'node_type.fan', holds: 'hand', shuffle: true });
  const start = await readJson(page, `${root}/boards/market.start.json`);
  expect(start.nodes.find((n: { node: string }) => n.node === 'node.market_2')).toEqual({ node: 'node.market_2', things: [{ component: 'die.die', copies: 1 }], shuffle: false });
});

test('a playtest is played on the board: drags along channels, End action, turns, and the log', async ({ page }) => {
  await harbour(page);
  await playtest(page);
  await expect(status(page)).toHaveText('Player 1’s turn in Round · 2 actions left');
  await expect(log(page)).toContainText('The playtest starts with 2 seats; the seed is 1234.');
  await expect(log(page)).toContainText('Shuffled at the start: Deck.');

  // The deck deals into a player area; the action waits for End action.
  await dragOn(page, [50, 45], [50, 250]);
  await expect(page.getByTestId('play-draft')).toContainText('from Deck to Hand (Player 1); it is Player 1’s now.');
  await page.getByRole('button', { name: 'End action' }).click();
  await expect(status(page)).toHaveText('Player 1’s turn in Round · 1 action left');

  // Not along a channel: refused, and the console says why.
  await dragOn(page, [50, 250], [250, 50]);
  await page.getByRole('radio', { name: 'Console' }).click();
  await expect(page.getByTestId('console')).toContainText('No channel joins Hand (Player 1) to Bank.');
  await page.getByRole('radio', { name: 'Log' }).click();

  // A coin from the purse to the bank: its chip is dragged (it sits under the node).
  await dragOn(page, [150, 250], [250, 50], 15.5);
  await expect(page.getByTestId('play-draft')).toContainText('Moved 1 Coins from Purse (Player 1) to Bank.');
  await page.getByRole('button', { name: 'End action' }).click();
  // Two actions make a turn: it is the second seat's.
  await expect(status(page)).toHaveText('Player 2’s turn in Round · 2 actions left');
  await expect(log(page)).toContainText('Player 2’s turn in Round.');

  // Only the seat whose turn it is acts; the Everything view acts as that seat.
  const [dx] = await copyOffset(page);
  await dragOn(page, [50, 45], [50 + dx, 250]);
  await expect(page.getByTestId('play-draft')).toContainText('to Hand (Player 2); it is Player 2’s now.');

  // Cmd+Z takes back the change under way, then steps back through the log.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('play-draft')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('log-position')).toHaveText('Step 2 of 3');
  await expect(status(page)).toHaveText('Player 1’s turn in Round · 1 action left');
  await expect(page.getByTestId('play-stepped-back')).toBeVisible();

  // Acting there asks first, then drops the later steps.
  await dragOn(page, [150, 250], [250, 50], 15.5);
  const ask = page.getByRole('dialog', { name: 'Play on from here?' });
  await expect(ask).toContainText('drops the 1 later step');
  await ask.getByRole('button', { name: 'Play on' }).click();
  await expect(page.getByTestId('log-position')).toHaveText('Step 2 of 2');
  await expect(page.getByTestId('play-draft')).toContainText('Moved 1 Coins');

  // While it runs, the design cannot be changed; Stop puts it back as it was.
  await page.getByRole('button', { name: 'Add a stage' }).click();
  await expect(page.getByTestId('tree-group-stages')).toContainText('1');
  await page.getByRole('radio', { name: 'Console' }).click();
  await expect(page.getByTestId('console')).toContainText('Stop the playtest to change the design.');
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.getByTestId('play-controls')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Playtest', exact: true })).toBeVisible();
  await expect(page.getByTestId('console')).toContainText('Playtest stopped. The design is as it was.');
});

test('each seat sees its own: a seat view hides the others’ hands, and play passes the device', async ({ page }) => {
  await harbour(page);
  await playtest(page);
  await page.getByLabel('View').selectOption('1');
  // Player 1 deals itself a card: its owner sees it, and the log names it.
  await dragOn(page, [50, 45], [50, 250]);
  await page.getByRole('button', { name: 'End action' }).click();
  await expect(log(page)).toContainText(/Moved (Gull|Crab) \(card\.(gull|crab)#\d\) from Deck to Hand \(Player 1\)/);
  // A second seat only knows a card was dealt.
  await page.getByLabel('View').selectOption('2');
  await expect(log(page)).toContainText('Moved a harbour card from Deck to Hand (Player 1)');
  await expect(log(page)).not.toContainText('card.gull#');
  // Player 2 cannot act in Player 1's turn.
  await dragOn(page, [150, 250], [250, 50], 15.5);
  await page.getByRole('radio', { name: 'Console' }).click();
  await expect(page.getByTestId('console')).toContainText('It is Player 1’s turn.');
  await page.getByRole('radio', { name: 'Log' }).click();

  // Back in Player 1's view, the turn ends; the board is covered until the device is passed.
  await page.getByLabel('View').selectOption('1');
  await dragOn(page, [150, 250], [250, 50], 15.5);
  await page.getByRole('button', { name: 'End action' }).click();
  const cover = page.getByTestId('play-cover');
  await expect(cover).toContainText('Pass the device to Player 2');
  await cover.getByRole('button', { name: 'Show Player 2’s view' }).click();
  await expect(cover).toHaveCount(0);
  await expect(page.getByLabel('View')).toHaveValue('2');
});

test('places and things are looked at in properties; rolls and draws can be forced, and a condition ends the game', async ({ page }) => {
  // The game ends when the bank holds 22 coins: the seat that put the last one in wins.
  await harbour(page, [
    { op: 'add-game-end', name: 'Bank full' },
    { op: 'set-game-end', id: 'game_end.bank_full', kind: 'count', node: 'node.market_3', resource: 'resource.coins', compare: 'at_least', value: 22 },
  ]);
  await playtest(page);

  // A forced roll of the die on the discard pile.
  await dragOn(page, [150, 50], [150, 50]);
  await expect(page.getByRole('heading', { name: 'Die' })).toBeVisible();
  await page.getByLabel('Force a roll').selectOption('4');
  await page.getByRole('button', { name: 'Roll it' }).click();
  await expect(page.getByTestId('play-draft')).toContainText('Rolled Die (die.die#1): 4 (chosen: a forced roll).');
  await page.getByRole('button', { name: 'End action' }).click();

  // The deck's top card, clicked, then the deck it is in: a forced draw of its bottom card into Player 1's hand.
  await dragOn(page, [50, 45], [50, 45]);
  await expect(page.getByText('Template', { exact: true }).locator('..')).toContainText('Harbour card');
  await page.getByText('In', { exact: true }).locator('..').getByRole('button').click();
  await expect(page.getByRole('heading', { name: 'Deck' })).toBeVisible();
  await expect(page.getByTestId('play-place-things').getByRole('button')).toHaveCount(5);
  await page.getByLabel('Draw to').selectOption('node.player_area_1@1');
  await page.getByLabel('Which').selectOption({ index: 5 });
  await page.getByRole('button', { name: 'Draw', exact: true }).click();
  await expect(page.getByTestId('play-draft')).toContainText('(chosen: a forced draw)');
  await page.getByRole('button', { name: 'End action' }).click();

  // Player 2 puts two coins in the bank, which ends the game.
  await expect(status(page)).toHaveText('Player 2’s turn in Round · 2 actions left');
  const [dx] = await copyOffset(page);
  await dragOn(page, [150 + dx, 250], [250, 50], 15.5);
  await page.getByRole('button', { name: 'End action' }).click();
  await dragOn(page, [150 + dx, 250], [250, 50], 15.5);
  await page.getByRole('button', { name: 'End action' }).click();
  await expect(status(page)).toHaveText('Game over. Bank full: Player 2 wins.');
  await expect(log(page)).toContainText('Bank full: Player 2 wins.');
  await page.getByRole('button', { name: 'The playtest' }).click().catch(() => {});
  await expect(page.getByText('won', { exact: true })).toBeVisible();
});
