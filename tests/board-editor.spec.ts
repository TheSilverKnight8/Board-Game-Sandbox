import { expect, test } from '@playwright/test';
import { at, board, click, counts, drag, drawZone, newProject, readFile, readJson, save, start, tool } from './helpers';

// The board editor (Stage 2), worked as a person would: made-up boards only.

const root = '/Projects/Island Test';

test('a zone is drawn on the table at its physical size, and saved as two files', async ({ page }) => {
  await start(page);
  await newProject(page);
  await drawZone(page, 'Main board', [40, 60], [260, 240]);
  await expect(page.getByTestId('tree-zone-zone.main_board')).toContainText('Main board');
  expect((await board(page)).zones[0].rect).toEqual({ x: 40, y: 60, w: 220, h: 180 });

  // Its size is typed in the project's unit.
  await expect(page.getByLabel('Zone width')).toHaveValue('22');
  await page.getByLabel('Zone height').fill('20 cm');
  await page.getByLabel('Zone height').press('Enter');
  expect((await board(page)).zones[0].rect.h).toBe(200);

  await save(page);
  expect(await readJson(page, `${root}/boards/main_board.json`)).toEqual({ id: 'zone.main_board', name: 'Main board', cells: [], nodes: [], channels: [] });
  expect(await readJson(page, `${root}/boards/main_board.layout.json`)).toEqual({ zone: 'zone.main_board', rect: [40, 60, 220, 200], cells: [], nodes: [], channels: [] });
});

test('a drag that ends before the screen catches up still ends where the pointer let go', async ({ page }) => {
  await start(page);
  await newProject(page);
  await tool(page, 'Zone');
  const a = await at(page, [40, 60]);
  const b = await at(page, [260, 240]);
  // Press, moves and release in one go, with no chance to draw in between.
  await page.evaluate(([a, b]) => {
    const canvas = document.querySelector('[data-testid="board-canvas"]')!;
    const send = (type: string, [x, y]: number[]) => canvas.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 7, bubbles: true }));
    send('pointerdown', a);
    send('pointermove', [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    send('pointermove', b);
    send('pointerup', b);
  }, [a, b]);
  const dialog = page.getByRole('dialog', { name: 'New zone' });
  await dialog.getByRole('button', { name: 'Make zone' }).click();
  expect((await board(page)).zones[0].rect).toEqual({ x: 40, y: 60, w: 220, h: 180 });
});

test('a click on a zone’s empty space selects the zone; a drag there selects an area', async ({ page }) => {
  await start(page);
  await newProject(page);
  await drawZone(page, 'Main board', [40, 60], [260, 240]);
  await drawZone(page, 'Market', [280, 60], [330, 120]);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Zone', exact: true })).toHaveCount(0);

  await click(page, [150, 150]);
  await expect(page.getByRole('heading', { name: 'Zone', exact: true })).toBeVisible();
  await expect(page.getByLabel('Zone name')).toHaveValue('Main board');
  // Shift adds another zone.
  await click(page, [300, 90], { modifiers: ['Shift'] });
  await expect(page.getByRole('heading', { name: 'Selection' })).toBeVisible();
  await expect(page.getByText('2 zones')).toBeVisible();

  // A drag inside a zone still selects what is in the area, not the zone.
  await page.keyboard.press('Escape');
  await click(page, [150, 150]);
  await page.getByRole('button', { name: 'Generate a grid…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Generate a grid in Main board' });
  await dialog.getByLabel('Rings').fill('1');
  await dialog.getByLabel('Rings').press('Tab');
  await dialog.getByRole('button', { name: 'Generate' }).click();
  await page.keyboard.press('Escape');
  await drag(page, [45, 65], [255, 235]);
  await expect(page.getByText('7 cells, 7 nodes, 12 channels')).toBeVisible();
});

test('a hex grid is generated in a zone; undo and redo take it away and bring it back', async ({ page }) => {
  await start(page);
  await newProject(page);
  await drawZone(page, 'Main board', [40, 60], [260, 240]);
  await page.getByRole('button', { name: 'Generate a grid…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Generate a grid in Main board' });
  await expect(dialog.getByTestId('grid-preview')).toContainText('smaller than the grid');
  await dialog.getByLabel('Rings').fill('1');
  await dialog.getByLabel('Rings').press('Tab');
  await expect(dialog.getByTestId('grid-preview')).toContainText('7 cells, 7 nodes and 12 channels');
  await dialog.getByRole('button', { name: 'Generate' }).click();
  expect(await counts(page)).toEqual({ cells: 7, nodes: 7, channels: 12 });

  await page.keyboard.press('ControlOrMeta+z');
  expect(await counts(page)).toEqual({ cells: 0, nodes: 0, channels: 0 });
  await page.keyboard.press('ControlOrMeta+Shift+z');
  expect(await counts(page)).toEqual({ cells: 7, nodes: 7, channels: 12 });
  await page.getByRole('button', { name: /^Undo/ }).click();
  expect(await counts(page)).toEqual({ cells: 0, nodes: 0, channels: 0 });
  await page.getByRole('button', { name: /^Redo/ }).click();

  await save(page);
  const logical = await readJson(page, `${root}/boards/main_board.json`);
  expect(logical.cells).toHaveLength(7);
  expect(logical.cells[0]).toBe('cell.main_board_1');
  expect(logical.channels).toHaveLength(12);
  // Each centre node sits on its own cell.
  expect(logical.nodes.every((n: { cells: string[] }) => n.cells.length === 1)).toBe(true);
});

test('undo leaves a text field’s own typing alone', async ({ page }) => {
  await start(page);
  await newProject(page);
  await drawZone(page, 'Main board', [40, 60], [260, 240]);
  const name = page.getByLabel('Zone name');
  await name.fill('Coast');
  await page.keyboard.press('ControlOrMeta+z');
  // The board still has its zone: the keys went to the field, not the board.
  expect((await board(page)).zones).toHaveLength(1);
});

test('node and channel types are made in the tree and given to pieces on the board', async ({ page }) => {
  await start(page);
  await newProject(page);
  await drawZone(page, 'Main board', [40, 60], [260, 240]);
  await page.getByRole('button', { name: 'Generate a grid…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Generate a grid in Main board' });
  await dialog.getByLabel('Rings').fill('1');
  await dialog.getByLabel('Rings').press('Tab');
  await dialog.getByRole('button', { name: 'Generate' }).click();

  await page.getByRole('button', { name: 'Add a node type' }).click();
  await expect(page.getByRole('heading', { name: 'Node type' })).toBeVisible();
  await page.getByLabel('Type name').fill('Land');
  await page.getByLabel('Type name').press('Enter');
  await page.getByLabel('ID', { exact: true }).fill('node_type.land');
  await page.getByLabel('ID', { exact: true }).press('Enter');
  await expect(page.getByTestId('tree-type-node_type.land')).toContainText('Land');

  await page.getByRole('button', { name: 'Add a channel type' }).click();
  await page.getByLabel('Type name').fill('Road');
  await page.getByLabel('Type name').press('Enter');
  await page.getByRole('radio', { name: 'One way' }).click();

  // Select everything inside the zone with a marquee, then type the nodes and channels.
  await tool(page, 'Select');
  await drag(page, [45, 65], [255, 235]);
  await expect(page.getByRole('heading', { name: 'Selection' })).toBeVisible();
  await page.getByLabel('Type of the selected nodes').selectOption({ label: 'Land' });
  await page.getByLabel('Type of the selected channels').selectOption({ label: 'Road' });
  const b = await board(page);
  expect(b.zones[0].nodes.every((n) => n.type === 'node_type.land')).toBe(true);
  expect(b.zones[0].channels.every((c) => c.type === 'channel_type.new_channel_type')).toBe(true);
  await expect(page.getByTestId('tree-type-node_type.land')).toContainText('7');

  await save(page);
  expect(await readJson(page, `${root}/types/node/land.json`)).toMatchObject({ id: 'node_type.land', name: 'Land' });
  expect(await readJson(page, `${root}/types/channel/new_channel_type.json`)).toMatchObject({ name: 'Road', direction: 'one_way', angle: 'any' });
  expect((await readJson(page, `${root}/boards/main_board.json`)).nodes[0].type).toBe('node_type.land');
});

test('a cell is drawn corner by corner, and channels join nodes to nodes and to zones', async ({ page }) => {
  await start(page);
  await newProject(page);
  await drawZone(page, 'Main board', [30, 50], [180, 190]);
  await drawZone(page, 'Market', [200, 50], [300, 130]);

  await tool(page, 'Cell');
  await click(page, [40, 70]);
  await click(page, [100, 70]);
  await click(page, [70, 120]);
  await page.keyboard.press('Enter');
  const cell = (await board(page)).zones[0].cells[0];
  expect(cell.points).toEqual([[40, 70], [100, 70], [70, 120]]);

  await tool(page, 'Node');
  await click(page, [150, 80]);
  await click(page, [150, 150]);
  const nodes = (await board(page)).zones[0].nodes;
  expect(nodes).toHaveLength(2);

  await tool(page, 'Channel');
  await drag(page, [150, 80], [150, 150]);
  await drag(page, [150, 150], [250, 90]);
  const channels = (await board(page)).zones[0].channels;
  expect(channels.map((c) => [c.from, c.to])).toEqual([
    [nodes[0].id, nodes[1].id],
    [nodes[1].id, 'zone.market'],
  ]);

  // A channel's properties name its ends; Reverse swaps them.
  await tool(page, 'Select');
  await page.getByTestId('tree-zone-zone.main_board').click();
  await click(page, [150, 115]);
  await expect(page.getByRole('heading', { name: 'Channel' })).toBeVisible();
  await page.getByRole('button', { name: 'Reverse' }).click();
  expect((await board(page)).zones[0].channels[0]).toMatchObject({ from: nodes[1].id, to: nodes[0].id });
});

test('a project can measure in inches, and the snapping step follows the unit', async ({ page }) => {
  await start(page);
  await newProject(page, 'Island Test', 'Inches');
  expect(await readJson(page, `${root}/manifest.json`)).toMatchObject({ version: 2, unit: 'in', snap: 3.175 });
  await expect(page.getByText('Snap 0.125 in')).toBeVisible();

  await page.getByRole('radio', { name: 'Centimetres' }).click();
  await expect(page.getByText('Snap 0.5 cm')).toBeVisible();
  await page.getByLabel('Snapping step').fill('1');
  await page.getByLabel('Snapping step').press('Enter');
  await page.getByRole('radio', { name: 'Inches' }).click();
  // A step that was set by hand stays as it is.
  await expect(page.getByText('Snap 0.394 in')).toBeVisible();
  await save(page);
  expect(await readJson(page, `${root}/manifest.json`)).toMatchObject({ unit: 'in', snap: 10 });
});

test('a saved layout is placed again turned, and goes through the library to another project', async ({ page }) => {
  await start(page);
  await newProject(page);
  await drawZone(page, 'Main board', [30, 50], [260, 230]);
  await page.getByRole('button', { name: 'Generate a grid…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Generate a grid in Main board' });
  await dialog.getByRole('radio', { name: 'Squares and rectangles' }).click();
  await dialog.getByLabel('Columns').fill('2');
  await dialog.getByLabel('Rows').fill('2');
  await dialog.getByLabel('Rows').press('Tab');
  await expect(dialog.getByTestId('grid-preview')).toContainText('4 cells, 4 nodes and 4 channels');
  await dialog.getByRole('button', { name: 'Generate' }).click();

  await page.getByTestId('tree-zone-zone.main_board').click();
  await page.getByRole('button', { name: 'Save contents as a layout…' }).click();
  const ask = page.getByRole('dialog', { name: 'Save as a layout' });
  await ask.getByLabel('Layout name').fill('Quad');
  await ask.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('tree-layout-layout.quad')).toContainText('Quad');

  await page.getByTestId('tree-layout-layout.quad').click();
  await page.getByRole('button', { name: 'Place on the board' }).click();
  await page.keyboard.press(']');
  await page.keyboard.press(']');
  await page.keyboard.press(']');
  await click(page, [70, 100]);
  const cells = (await board(page)).zones[0].cells;
  expect(cells).toHaveLength(8);
  // Turned 45 degrees: the placed squares stand on their corners.
  const placed = cells[4].points;
  expect(new Set(placed.map((p) => Math.round(p[0] * 100) / 100)).size).toBe(3);

  await page.getByTestId('tree-layout-layout.quad').click();
  await page.getByRole('button', { name: 'Copy to the library' }).click();
  await expect(page.getByTestId('tree-library-layouts/quad.json')).toContainText('Quad');
  expect(await readFile(page, '/Library/Board Game Design Sandbox/library/layouts/quad.json')).toContain('"layout.quad"');

  await save(page);
  await page.getByRole('button', { name: 'Close the project' }).click();
  await newProject(page, 'Second Test');
  await page.getByTestId('tree-library-layouts/quad.json').click();
  await page.getByRole('button', { name: 'Copy into this project' }).click();
  await expect(page.getByTestId('tree-layout-layout.quad')).toContainText('Quad');
  await save(page);
  expect(await readJson(page, '/Projects/Second Test/boards/saved/quad.json')).toMatchObject({ id: 'layout.quad', name: 'Quad' });
});

test('a board file that cannot be read is kept and listed, and the rest still opens', async ({ page }) => {
  await start(page);
  await newProject(page);
  await drawZone(page, 'Main board', [40, 60], [260, 240]);
  await save(page);
  await page.getByRole('button', { name: 'Close the project' }).click();
  await page.evaluate((r) => {
    const disk = (window as unknown as { __bgds: { disk: { files: Map<string, Uint8Array> } } }).__bgds.disk;
    disk.files.set(`${r}/boards/coast.json`, new TextEncoder().encode('{ not json'));
  }, root);
  await page.getByRole('button', { name: 'Open project folder' }).click();
  await page.getByLabel('Path').fill(root);
  await page.getByRole('button', { name: 'Choose' }).click();
  await expect(page.getByTestId('tree-zone-zone.main_board')).toBeVisible();
  await expect(page.getByTestId('tree-group-broken')).toContainText('Could not be read');
  await expect(page.getByTestId('console')).toContainText('boards/coast.json');
  // It is left exactly as it was when the project is saved again.
  await page.getByLabel('Zone name').waitFor({ state: 'detached' }).catch(() => undefined);
  await page.getByTestId('tree-zone-zone.main_board').click();
  await page.getByLabel('Zone name').fill('Main board 2');
  await page.getByLabel('Zone name').press('Enter');
  await save(page);
  expect(await readFile(page, `${root}/boards/coast.json`)).toBe('{ not json');
});
