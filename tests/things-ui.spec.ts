import { expect, test, type Page } from '@playwright/test';
import { at, choosePath, drawZone, editBoard, newProject, readFile, readJson, save, start, writeFile } from './helpers';

// Things (Stage 3), worked as a person would: the component editor, the data table, the
// project tree, the board and the properties panel. Made-up games only.

const root = '/Projects/Island Test';

type Doc = {
  zones: { id: string; perSeat: boolean; seatCopies: { x: number; y: number; degrees: number }[]; art: string | null; nodes: { id: string; things: unknown[]; resources: Record<string, number> }[] }[];
  templates: { id: string; name: string; components: { id: string; name: string; values: Record<string, string> }[]; faces: { name: string; elements: { id: string; type: string; text?: string; x: number; y: number }[] }[]; fields: { key: string }[] }[];
  assets: { id: string; file: string }[];
  resources: { id: string }[];
};

const doc = (page: Page) => page.evaluate(() => (window as unknown as { __bgds: { app: { get(): { board: Doc } } } }).__bgds.app.get().board);

/** A red pixel. */
const PNG = Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

async function addTemplate(page: Page, kind: string) {
  await page.getByRole('button', { name: 'Add a template' }).click();
  await page.getByRole('menuitem', { name: kind, exact: true }).click();
}

test('a card template is laid out in the component editor and filled from its data table', async ({ page }) => {
  await start(page);
  await newProject(page);
  await addTemplate(page, 'Card');
  await expect(page.getByTestId('tree-template-template.card_template')).toContainText('Card template');
  // A card is poker size, with a front and a back.
  await expect(page.getByLabel('Card size')).toHaveValue('Poker');
  await page.getByRole('button', { name: 'Component editor', exact: true }).click();
  await expect(page.getByTestId('designer')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'front' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'back' })).toBeVisible();

  // A text element showing each card's name.
  await page.getByRole('button', { name: 'Add text' }).click();
  await page.getByLabel('Text', { exact: true }).fill('{name}');
  await page.getByLabel('Text', { exact: true }).press('Enter');
  const el = (await doc(page)).templates[0].faces[0].elements[0];
  expect(el).toMatchObject({ type: 'text', text: '{name}' });

  // Dragged on the face, it moves in half-millimetre steps.
  const canvas = page.getByTestId('designer-canvas');
  await canvas.focus();
  await page.keyboard.press('ArrowRight');
  expect((await doc(page)).templates[0].faces[0].elements[0].x).toBeCloseTo(el.x + 0.5, 5);

  // A field, then rows in the data table.
  await page.getByRole('tab', { name: 'Data table' }).click();
  await page.getByRole('button', { name: 'Field', exact: true }).click();
  await page.getByLabel('New field name').last().fill('Cost');
  await page.getByLabel('New field name').last().press('Enter');
  await page.getByRole('button', { name: 'Add a row' }).click();
  await page.getByRole('button', { name: 'Add a row' }).click();
  const table = page.getByTestId('data-table');
  await expect(table).toContainText('2 rows, 2 copies');
  const first = table.getByTestId('row-card.card_template_1');
  await first.getByLabel('Name').fill('Harbour');
  await first.getByLabel('Name').press('Enter');
  await first.getByLabel('Cost').fill('3');
  await first.getByLabel('Cost').press('Enter');
  await first.getByLabel('Copies').fill('4');
  await first.getByLabel('Copies').press('Enter');
  await expect(table).toContainText('2 rows, 5 copies');

  await save(page);
  const tpl = await readJson(page, `${root}/templates/card_template.json`);
  expect(tpl).toMatchObject({ id: 'template.card_template', kind: 'kind.card', size: [63, 88], fields: [{ key: 'cost', name: 'Cost', type: 'text' }] });
  expect(tpl.faces[0].elements[0]).toMatchObject({ type: 'text', text: '{name}' });
  expect(await readFile(page, `${root}/tables/card_template.csv`)).toBe('id,name,copies,tags,visibility,cost\ncard.card_template_1,Harbour,4,,,3\ncard.card_template_2,Card template 2,1,,,\n');
});

test('a CSV file fills a data table, and its new columns become fields', async ({ page }) => {
  await start(page);
  await newProject(page);
  await addTemplate(page, 'Tile');
  await writeFile(page, '/Projects/tiles.csv', 'Name,Copies,Victory points\nForest,3,1\n"Lake, deep",2,0\n');
  await page.getByRole('button', { name: 'Data table', exact: true }).click();
  await page.getByRole('button', { name: 'Import CSV…' }).click();
  await choosePath(page, 'Import a CSV file', '/Projects/tiles.csv');
  const t = (await doc(page)).templates[0];
  expect(t.fields.map((f) => f.key)).toEqual(['victory_points']);
  expect(t.components.map((c) => [c.name, c.values.victory_points])).toEqual([
    ['Forest', '1'],
    ['Lake, deep', '0'],
  ]);
  await expect(page.getByTestId('data-table')).toContainText('2 rows, 5 copies');
});

test('a component dragged from the project tree starts the game on a node, held the way its type says', async ({ page }) => {
  await start(page);
  await newProject(page);
  await drawZone(page, 'Main board', [40, 40], [260, 200]);
  await editBoard(page, { op: 'add-type', kind: 'node', name: 'Market' });
  await editBoard(page, { op: 'add-node', anchor: { at: 'free', pos: [150, 120] }, type: 'node_type.market' });
  await editBoard(page, { op: 'add-template', kind: 'kind.card' });
  await editBoard(page, { op: 'add-component', template: 'template.card_template' });

  await page.getByTestId('tree-type-node_type.market').click();
  await page.getByRole('radio', { name: 'Spread' }).click();
  await page.getByTestId('tree-template-template.card_template').locator('[aria-hidden]').first().click();
  const row = page.getByTestId('tree-component-card.card_template_1');
  await expect(row).toBeVisible();

  const box = (await row.boundingBox())!;
  const [x, y] = await at(page, [150, 120]);
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 20, { steps: 4 });
  await page.mouse.move(x, y, { steps: 6 });
  await page.mouse.up();
  expect((await doc(page)).zones[0].nodes[0].things).toEqual([{ component: 'card.card_template_1', copies: 1, face: null, owner: null }]);
  // The node is selected, with what it starts with.
  await expect(page.getByText('Starts with (spread)')).toBeVisible();

  // Dropped again, the copies add up; a click on the card selects its node.
  await page.getByTestId('tree-project').click();
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x + 10, y + 20, { steps: 6 });
  await page.mouse.up();
  expect((await doc(page)).zones[0].nodes[0].things).toEqual([{ component: 'card.card_template_1', copies: 2, face: null, owner: null }]);
  await page.getByTestId('tree-project').click();
  const card = await at(page, [150, 140]);
  await page.mouse.click(card[0], card[1]);
  await expect(page.getByRole('textbox', { name: 'ID', exact: true })).toHaveValue('node.main_board_1');

  await save(page);
  expect(await readJson(page, `${root}/boards/main_board.start.json`)).toEqual({ zone: 'zone.main_board', nodes: [{ node: 'node.main_board_1', things: [{ component: 'card.card_template_1', copies: 2 }] }] });
});

test('a node type that blocks a kind refuses it, and says why', async ({ page }) => {
  await start(page);
  await newProject(page);
  await drawZone(page, 'Main board', [40, 40], [200, 160]);
  await editBoard(page, { op: 'add-type', kind: 'node', name: 'Market' });
  await editBoard(page, { op: 'add-node', anchor: { at: 'free', pos: [100, 100] }, type: 'node_type.market' });
  await editBoard(page, { op: 'add-template', kind: 'kind.piece' });
  await editBoard(page, { op: 'add-component', template: 'template.piece_template' });
  await page.getByTestId('tree-type-node_type.market').click();
  await page.getByLabel('Blocks: add').selectOption('kind.piece');
  await expect(page.getByTestId('panel-properties').getByTitle('kind.piece')).toContainText('Every piece');

  await page.getByTestId('tree-zone-zone.main_board').click();
  const node = await at(page, [100, 100]);
  await page.mouse.click(node[0], node[1]);
  await page.getByLabel('Add a starting thing').selectOption('piece.piece_template_1');
  await expect(page.getByTestId('console')).toContainText('Market nodes do not take Piece template 1.');
  expect((await doc(page)).zones[0].nodes[0].things).toEqual([]);
});

test('a node starts with resources, within its limits', async ({ page }) => {
  await start(page);
  await newProject(page);
  await drawZone(page, 'Main board', [40, 40], [200, 160]);
  await editBoard(page, { op: 'add-node', anchor: { at: 'free', pos: [100, 100] }, type: null });
  await page.getByRole('button', { name: 'Add a resource' }).click();
  await page.getByLabel('Resource name').fill('Gold');
  await page.getByLabel('Resource name').press('Enter');
  const node = await at(page, [100, 100]);
  await page.mouse.click(node[0], node[1]);
  await page.getByRole('combobox', { name: 'Add a resource' }).selectOption({ label: 'Gold' });
  await page.getByLabel('Highest Gold').fill('10');
  await page.getByLabel('Highest Gold').press('Enter');
  await page.getByLabel('Starting Gold').fill('12');
  await page.getByLabel('Starting Gold').press('Enter');
  await expect(page.getByTestId('console')).toContainText('12 is above this node');
  await page.getByLabel('Starting Gold').fill('7');
  await page.getByLabel('Starting Gold').press('Enter');
  const id = (await doc(page)).resources[0].id;
  expect((await doc(page)).zones[0].nodes[0].resources).toEqual({ [id]: 7 });
  await save(page);
  expect(await readJson(page, `${root}/boards/main_board.json`)).toMatchObject({ nodes: [{ id: 'node.main_board_1', limits: { [id]: [null, 10] } }] });
});

test('a per-seat zone gets a copy for each seat, which moves and turns on its own', async ({ page }) => {
  await start(page);
  await newProject(page);
  await drawZone(page, 'Player area', [40, 40], [140, 100]);
  await page.getByText('A copy for each seat').click();
  expect((await doc(page)).zones[0].perSeat).toBe(true);

  // Seat 2's copy lies beside the zone: its tab is grabbed and dragged down.
  const tab = await at(page, [40 + 100 + 20 + 4, 40]);
  await page.mouse.move(tab[0], tab[1] - 8);
  await page.mouse.down();
  await page.mouse.move(tab[0], tab[1] + 40, { steps: 4 });
  await page.mouse.move(tab[0], tab[1] + 92, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole('heading', { name: 'Player 2’s copy' })).toBeVisible();
  const moved = (await doc(page)).zones[0].seatCopies[0];
  expect(moved.x).toBe(160);
  expect(moved.y).toBeGreaterThan(40);
  await page.keyboard.press(']');
  expect((await doc(page)).zones[0].seatCopies[0].degrees).toBe(15);
  await page.getByRole('button', { name: 'Turn right' }).click();
  expect((await doc(page)).zones[0].seatCopies[0].degrees).toBe(105);

  // A node on seat 3's copy (not moved: beside seat 2's place) is the zone's own node.
  await editBoard(page, { op: 'add-node', anchor: { at: 'free', pos: [90, 70] }, type: null });
  const seat3 = (await doc(page)).zones[0].seatCopies[1] ?? { x: 160 + 100 + 20, y: moved.y, degrees: 0 };
  const onCopy = await at(page, [seat3.x + 50, seat3.y + 30]);
  await page.mouse.click(onCopy[0], onCopy[1]);
  await expect(page.getByRole('textbox', { name: 'ID', exact: true })).toHaveValue('node.player_area_1');

  await save(page);
  const layout = await readJson(page, `${root}/boards/player_area.layout.json`);
  expect(layout.seat_copies[0]).toEqual([160, moved.y, 105]);
  expect(await readJson(page, `${root}/boards/player_area.json`)).toMatchObject({ per_seat: true });
});

test('players: the count and the seats are kept in the manifest', async ({ page }) => {
  await start(page);
  await newProject(page);
  await page.getByTestId('tree-players').click();
  await page.getByLabel('Most players').fill('5');
  await page.getByLabel('Most players').press('Enter');
  await page.getByLabel('Seat 1 name').fill('North');
  await page.getByLabel('Seat 1 name').press('Enter');
  await expect(page.getByTestId('tree-players')).toContainText('2–5');
  await save(page);
  const m = await readJson(page, `${root}/manifest.json`);
  expect(m.players.max).toBe(5);
  expect(m.players.seats).toHaveLength(5);
  expect(m.players.seats[0].name).toBe('North');
});

test('an image is imported as an asset and shown as a zone’s art', async ({ page }) => {
  await start(page);
  await newProject(page);
  await writeFile(page, '/Projects/island.png', PNG);
  await page.getByRole('button', { name: 'Import assets' }).click();
  await choosePath(page, 'Import assets', '/Projects/island.png');
  await expect(page.getByTestId('tree-asset-asset.island')).toContainText('island.png');
  await page.getByTestId('tree-asset-asset.island').click();
  await expect(page.getByRole('img', { name: 'preview face' })).toBeVisible();

  await drawZone(page, 'Main board', [40, 40], [200, 160]);
  await page.getByLabel('Zone art').selectOption('asset.island');
  await save(page);
  expect(await readJson(page, `${root}/boards/main_board.layout.json`)).toMatchObject({ art: 'asset.island' });
  expect((await readJson(page, `${root}/assets/assets.json`)).assets.map((a: { id: string }) => a.id)).toEqual(['asset.island']);
  expect(await readFile(page, `${root}/assets/island.png`)).not.toBeNull();
  // In use, deleting it asks first.
  await page.getByTestId('tree-asset-asset.island').click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('dialog', { name: 'Delete “asset.island”?' })).toBeVisible();
});
