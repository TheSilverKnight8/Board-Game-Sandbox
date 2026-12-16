import { expect, test, type Page } from '@playwright/test';
import { at, editBoard, readFile, save } from './helpers';
import { harbour, playtest } from './harbour';

// The language in the editor and in play (Stage 5), worked as a person would, with the
// made-up game "Harbour Run". Made-up games and rules only.

const root = '/Projects/Island Test';

/** A rules file's text as the design holds it. */
function rulesText(page: Page, path: string) {
  return page.evaluate((p) => {
    const board = (window as unknown as { __bgds: { app: { get(): { board: { rules: { path: string; text: string }[] } } } } }).__bgds.app.get().board;
    return board.rules.find((r) => r.path === p)?.text ?? null;
  }, path);
}

const editor = (page: Page) => page.getByTestId('rules-editor');
const status = (page: Page) => page.getByTestId('rules-status');
const log = (page: Page) => page.getByTestId('history-log');

/** A seat's properties in the playtest overview. */
const propsOf = (page: Page, seat: string) => page.getByText(seat, { exact: true }).locator('..').filter({ has: page.locator('dl') });

/** Clicks a point on the board, in millimetres. */
async function clickOn(page: Page, p: [number, number]) {
  const [x, y] = await at(page, p);
  await page.mouse.click(x, y);
}

test('the Rules tab: a new file, colours, indentation, completion, live errors, one undo step per visit, and saved as a file', async ({ page }) => {
  await harbour(page);
  await page.getByRole('tab', { name: 'Rules', exact: true }).click();
  await expect(page.getByTestId('rules-panel')).toContainText('The game has no rules yet.');
  await page.getByRole('button', { name: 'New file' }).click();
  await expect(page.getByLabel('Rules file', { exact: true })).toHaveValue('rules/rules.rules');
  await expect(page.getByTestId('tree-rules-rules/rules.rules')).toBeVisible();

  // A line ending with a colon indents the next one by a step.
  await editor(page).click();
  await page.keyboard.type('on start(game):');
  await page.keyboard.press('Enter');
  await page.keyboard.type('note "Hello"');
  await expect.poll(() => rulesText(page, 'rules/rules.rules')).toBe('on start(game):\n    note "Hello"');
  await expect(status(page)).toHaveText('No problems');
  // Keywords and text are coloured as the language reads them.
  await expect(editor(page).locator('.cm-rk', { hasText: /^on$/ })).toHaveCount(1);
  await expect(editor(page).locator('.cm-rs')).toHaveText('"Hello"');

  // A mistake shows at once, in the gutter and the count.
  await page.keyboard.press('Enter');
  await page.keyboard.type('note nothing_here');
  await expect(status(page)).toHaveText('1 error');
  await expect(page.locator('.cm-lint-marker-error')).toHaveCount(1);
  await expect(page.getByLabel('Rules file', { exact: true }).locator('option')).toHaveText(['rules (1 error)']);
  for (let i = 0; i < 'nothing_here'.length; i++) await page.keyboard.press('Backspace');

  // After a dot, completion offers what the name holds: here the nodes, by their IDs.
  await page.keyboard.type('node.mark');
  const list = page.locator('.cm-tooltip-autocomplete');
  await expect(list).toContainText('market_1');
  await expect(list).toContainText('market_3');
  // CodeMirror takes Enter as a choice only once the list has shown for 75 ms (its interactionDelay).
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await expect.poll(() => rulesText(page, 'rules/rules.rules')).toBe('on start(game):\n    note "Hello"\n    note node.market_1');
  await expect(status(page)).toHaveText('No problems');

  // Out of the editor, Cmd+Z takes back the whole visit in one step, and redo brings it back.
  await page.getByTestId('tree-project').click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => rulesText(page, 'rules/rules.rules')).toBe('');
  await expect(editor(page)).toHaveText('');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(() => rulesText(page, 'rules/rules.rules')).toBe('on start(game):\n    note "Hello"\n    note node.market_1');

  await save(page);
  expect(await readFile(page, `${root}/rules/rules.rules`)).toBe('on start(game):\n    note "Hello"\n    note node.market_1');
});

test('rules written on a stage: its Rules button makes the file, the tree marks it, and it follows the stage’s ID', async ({ page }) => {
  await harbour(page);
  await page.getByTestId('tree-stage-stage.round').click();
  await page.getByRole('button', { name: 'Rules', exact: true }).click();
  await expect(page.getByLabel('Rules file', { exact: true })).toHaveValue('rules/stage/round.rules');
  await expect(page.getByTestId('rules-mark-stage.round')).toBeVisible();
  await expect(page.getByTestId('tree-rules-rules/stage/round.rules')).toBeVisible();
  await editor(page).click();
  await page.keyboard.type('on start(self):');
  await page.keyboard.press('Enter');
  await page.keyboard.type('note "A round begins."');
  await expect(status(page)).toHaveText('No problems');

  // Renamed, the stage takes its rules with it.
  await page.getByTestId('tree-project').click();
  await editBoard(page, { op: 'rename', from: 'stage.round', to: 'stage.turn' });
  await expect(page.getByLabel('Rules file', { exact: true })).toHaveValue('rules/stage/turn.rules');
  await expect(page.getByTestId('rules-mark-stage.turn')).toBeVisible();
  await save(page);
  expect(await readFile(page, `${root}/rules/stage/turn.rules`)).toBe('on start(self):\n    note "A round begins."');
  expect(await readFile(page, `${root}/rules/stage/round.rules`)).toBeNull();
});

/** Deals two cards to each seat; a roll by the rules makes the roller give up a card for fame; Trade asks the other seat for a card. */
const RULES = `property Player.fame: Number = 0

on start(game):
    for each p in players:
        draw(node.market_1, p.player_area_1, 2)

action throw:
    roll node.market_2.things where it is Die

on roll(dice):
    ask actor "Give up a card" choose 1 from actor.player_area_1.things
    move chosen to node.market_2
    actor.fame += 1

action trade if count(actor.player_area_1.things) > 0:
    other = random(players where it != actor)
    ask other "Give a card back" choose 1 from other.player_area_1.things
    move chosen to actor.player_area_1
`;

test('a playtest with rules: a forced roll, a question answered on the board, a property, and the device passed to the seat asked', async ({ page }) => {
  await harbour(page, [
    { op: 'add-rules', name: 'Game' },
    { op: 'set-rules', path: 'rules/game.rules', text: RULES },
  ]);
  await playtest(page);
  await expect(log(page)).toContainText('rules/game.rules line 3: on start');
  await expect(page.getByTestId('play-bar-action-throw')).toBeVisible();
  await expect(page.getByTestId('play-bar-action-trade')).toBeVisible();
  // Rules cannot be edited while the playtest runs.
  await page.getByRole('tab', { name: 'Rules', exact: true }).click();
  await expect(page.getByTestId('rules-panel')).toContainText('Stop the playtest to edit the rules.');
  await page.getByRole('tab', { name: 'Console and log', exact: true }).click();
  await page.getByRole('radio', { name: 'Log', exact: true }).click();

  // The die, looked at: its next roll by the rules is forced, and the overview lists the queue.
  await clickOn(page, [150, 50]);
  await expect(page.getByRole('heading', { name: 'Die' })).toBeVisible();
  await page.getByLabel('The rules’ next roll').selectOption('6');
  await page.getByRole('button', { name: 'Queue' }).click();
  await page.getByRole('button', { name: 'The playtest' }).click();
  await expect(page.getByTestId('play-force')).toHaveText('Next roll: 6');
  await expect(propsOf(page, 'Player 1')).toContainText('fame0');

  // Throw: the rules roll, then ask Player 1 to give up a card, marked on the board and listed.
  await page.getByTestId('play-bar-action-throw').click();
  // While it waits, the log shows what led to the question.
  await expect(page.getByTestId('log-waiting')).toContainText('Waiting for Player 1’s answer');
  await expect(page.getByTestId('log-waiting')).toContainText('Rolled Die (die.die#1): 6 (chosen: a forced roll).');
  await expect(page.getByTestId('play-ask-bar')).toContainText('Choose one on the board or in the properties panel.');
  await expect(page.getByTestId('play-status')).toContainText('The rules ask Player 1: Give up a card');
  const ask = page.getByTestId('play-ask');
  await expect(ask.getByRole('list', { name: 'Choices' }).getByRole('button')).toHaveCount(2);

  // Answered by clicking a card in the hand on the board.
  await clickOn(page, [50, 250]);
  await expect(ask).toHaveCount(0);
  await expect(page.getByTestId('log-waiting')).toHaveCount(0);
  await expect(log(page)).toContainText('Rolled Die (die.die#1): 6 (chosen: a forced roll).');
  await expect(log(page)).toContainText('Player 1 answers “Give up a card”.');
  await expect(log(page)).toContainText(/Moved (Gull|Crab) \(card\.(gull|crab)#\d\) from Hand \(Player 1\) to Discard\./);
  await expect(propsOf(page, 'Player 1')).toContainText('fame1');
  // The forced roll is used once the answer is in (taking the question back would have kept it).
  await expect(page.getByTestId('play-force')).toHaveCount(0);

  // In Player 1's view, Trade asks Player 2: the board is covered until the device is passed.
  await page.getByLabel('View').selectOption('1');
  await page.getByTestId('play-bar-action-trade').click();
  const cover = page.getByTestId('play-cover');
  await expect(cover).toContainText('Pass the device to Player 2');
  await expect(cover).toContainText('The rules ask Player 2 something.');
  await cover.getByRole('button', { name: 'Show Player 2’s view' }).click();
  await ask.getByRole('list', { name: 'Choices' }).getByRole('button').first().click();
  await expect(log(page)).toContainText('Player 2 answers “Give a card back”.');
  await expect(log(page)).toContainText('to Hand (Player 1); it is Player 1’s now.');
  // Two actions made the turn: it is Player 2's, whose view is already showing.
  await expect(page.getByTestId('play-status')).toContainText('Player 2’s turn in Round');
});
