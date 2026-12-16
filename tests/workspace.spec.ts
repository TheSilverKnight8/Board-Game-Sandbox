import { expect, test } from '@playwright/test';
import { newProject, readFile, start } from './helpers';

test('Home shows the app, its three ways in, and the full logo', async ({ page }) => {
  await start(page);
  await expect(page.getByRole('heading', { name: 'Board Game Design Sandbox' })).toBeVisible();
  for (const name of ['New project', 'Open project folder', 'Open packed project']) await expect(page.getByRole('button', { name })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Croswell Industries: Making your life easier' })).toBeVisible();
});

test('a new project opens in the workspace with its folders in the tree', async ({ page }) => {
  await start(page);
  await newProject(page);
  for (const [key, label] of [['zones', 'Zones'], ['layouts', 'Saved layouts'], ['node-types', 'Node types'], ['channel-types', 'Channel types']]) await expect(page.getByTestId(`tree-group-${key}`)).toContainText(label);
  for (const [key, label] of [['templates', 'Templates'], ['kinds', 'Kinds'], ['resources', 'Resources'], ['assets', 'Assets']]) await expect(page.getByTestId(`tree-group-${key}`)).toContainText(label);
  await expect(page.getByTestId('tree-players')).toContainText('2–4');
  // Templates, tables, assets and rules show as what they are, not as folders.
  await expect(page.getByTestId('tree-group-rules')).toContainText('Rules');
  await expect(page.getByTestId('tree-folder-rules')).toHaveCount(0);
  await expect(page.getByTestId('tree-folder-templates')).toHaveCount(0);
  await expect(page.getByTestId('console')).toContainText('Created “Island Test” at /Projects/Island Test');
  await expect(page.getByTestId('board-canvas')).toBeVisible();
  // The C mark, not the full logo, away from Home.
  await expect(page.getByRole('img', { name: 'Croswell Industries', exact: true })).toBeVisible();
  expect(JSON.parse((await readFile(page, '/Projects/Island Test/manifest.json'))!)).toEqual({
    format: 'board-game-design-sandbox',
    version: 5,
    name: 'Island Test',
    unit: 'cm',
    snap: 5,
    players: {
      min: 2,
      max: 4,
      seats: [
        { name: 'Player 1', color: '#fc3f3f' },
        { name: 'Player 2', color: '#3d6fb6' },
        { name: 'Player 3', color: '#d9a441' },
        { name: 'Player 4', color: '#4f8a3c' },
      ],
    },
  });
});

test('a change shows as unsaved until Cmd+S saves it', async ({ page }) => {
  await start(page);
  await newProject(page);
  const name = page.getByLabel('Game name');
  await name.fill('Renamed Game');
  await name.press('Enter');
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();
  expect(JSON.parse((await readFile(page, '/Projects/Island Test/manifest.json'))!).name).toBe('Island Test');

  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByText('Unsaved changes', { exact: true })).toHaveCount(0);
  await expect(page.getByTestId('console')).toContainText('Saved (1 file written)');
  expect(JSON.parse((await readFile(page, '/Projects/Island Test/manifest.json'))!).name).toBe('Renamed Game');
});

test('closing with unsaved changes asks first', async ({ page }) => {
  await start(page);
  await newProject(page);
  await page.getByLabel('Game name').fill('Changed');
  await page.getByLabel('Game name').press('Enter');
  await page.getByRole('button', { name: 'Close the project' }).click();
  const dialog = page.getByRole('dialog', { name: 'Save changes to “Changed”?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('project-name')).toHaveText('Changed');

  await page.getByRole('button', { name: 'Close the project' }).click();
  await page.getByRole('button', { name: "Don't save" }).click();
  await expect(page.getByRole('button', { name: 'New project' })).toBeVisible();

  await page.getByRole('button', { name: 'Open project folder' }).click();
  await page.getByLabel('Path').fill('/Projects/Island Test');
  await page.getByRole('button', { name: 'Choose' }).click();
  await expect(page.getByTestId('project-name')).toHaveText('Island Test');
});

test('a folder that is not a project says so on Home', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Open project folder' }).click();
  await page.getByLabel('Path').fill('/Nowhere');
  await page.getByRole('button', { name: 'Choose' }).click();
  await expect(page.getByRole('alert')).toContainText('Could not open /Nowhere');
});

test('a project packs into one file and unpacks into a new folder', async ({ page }) => {
  await start(page);
  await newProject(page, 'Packed Game');
  await page.getByRole('button', { name: 'Pack', exact: true }).click();
  await expect(page.getByLabel('Path')).toHaveValue('/Projects/Packed Game.bgsandbox');
  await page.getByRole('button', { name: 'Choose' }).click();
  await expect(page.getByTestId('console')).toContainText('Packed into /Projects/Packed Game.bgsandbox');

  await page.getByRole('button', { name: 'Close the project' }).click();
  await page.getByRole('button', { name: 'Open packed project' }).click();
  await page.getByLabel('Path').fill('/Projects/Packed Game.bgsandbox');
  await page.getByRole('button', { name: 'Choose' }).click();
  await expect(page.getByLabel('Path')).toHaveValue('/Projects');
  await page.getByRole('button', { name: 'Choose' }).click();
  await expect(page.getByTestId('console')).toContainText('Unpacked “Packed Game” at /Projects/Packed Game 2');
  expect(await readFile(page, '/Projects/Packed Game 2/manifest.json')).toContain('"Packed Game"');
});

test('packing with unsaved changes offers to save first', async ({ page }) => {
  await start(page);
  await newProject(page, 'Edits');
  await page.getByLabel('Game name').fill('Edits Two');
  await page.getByLabel('Game name').press('Enter');
  await page.getByRole('button', { name: 'Pack', exact: true }).click();
  await page.getByRole('button', { name: 'Save and pack' }).click();
  await page.getByRole('button', { name: 'Choose' }).click();
  await expect(page.getByTestId('console')).toContainText('Packed into');
  expect(await readFile(page, '/Projects/Edits/manifest.json')).toContain('"Edits Two"');
});

test('a panel dragged out of its dock floats, and docks again', async ({ page }) => {
  await start(page);
  await newProject(page);
  const header = page.getByTestId('panel-tree').locator('header');
  const box = (await header.boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + 200, { steps: 8 });
  await page.mouse.move(box.x + 500, box.y + 220, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('floating-tree')).toBeVisible();
  await expect(page.getByTestId('panel-tree')).toHaveCount(0);
  // The floating tree still works.
  await page.getByTestId('floating-tree').getByTestId('tree-project').click();
  await expect(page.getByTestId('panel-properties')).toContainText('Measure in');

  await page.getByTestId('floating-tree').getByRole('button', { name: 'Dock' }).click();
  await expect(page.getByTestId('panel-tree')).toBeVisible();
});

test('a panel let go inside its own dock stays docked', async ({ page }) => {
  await start(page);
  await newProject(page);
  const header = page.getByTestId('panel-properties').locator('header');
  const box = (await header.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 120, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId('panel-properties')).toBeVisible();
  await expect(page.getByTestId('floating-properties')).toHaveCount(0);
});

test('docks resize by their edges, and the layout is remembered', async ({ page }) => {
  await start(page);
  await newProject(page);
  const tree = page.getByTestId('panel-tree');
  const before = (await tree.boundingBox())!.width;
  const edge = page.getByRole('separator').first();
  const e = (await edge.boundingBox())!;
  await page.mouse.move(e.x + e.width / 2, e.y + 200);
  await page.mouse.down();
  await page.mouse.move(e.x + 80, e.y + 200, { steps: 5 });
  await page.mouse.up();
  const after = (await tree.boundingBox())!.width;
  expect(after).toBeGreaterThan(before + 60);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('bgds.layout.v1')!).left);
  expect(Math.abs(saved - after)).toBeLessThan(3);
});

test('the board canvas pans and zooms', async ({ page }) => {
  await start(page);
  await newProject(page);
  const canvas = page.getByTestId('board-canvas');
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect(page.getByTestId('zoom')).not.toHaveText('100%');
  await page.getByTestId('zoom').click();
  await expect(page.getByTestId('zoom')).toHaveText('100%');
});
