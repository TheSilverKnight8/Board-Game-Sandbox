import { expect, type Page } from '@playwright/test';

// Helpers for the tests that work the app in a browser, on its in-memory folders.

type Hooks = {
  disk: { files: Map<string, Uint8Array> };
  app: { get(): { board: Board | null; selection: unknown; project: { manifest: Record<string, unknown> } | null } };
  canvas: { toPage(p: [number, number]): [number, number] };
};

export type Board = {
  zones: { id: string; name: string; rect: { x: number; y: number; w: number; h: number }; cells: { id: string; points: [number, number][] }[]; nodes: { id: string; type: string | null }[]; channels: { id: string; from: string; to: string; type: string | null }[] }[];
  nodeTypes: { id: string; name: string; color: string }[];
  channelTypes: { id: string; name: string }[];
  layouts: { id: string; name: string }[];
};

/** Reads a file from the app's in-memory folders. */
export function readFile(page: Page, path: string) {
  return page.evaluate((p) => {
    const disk = (window as unknown as { __bgds: Hooks }).__bgds.disk;
    const data = disk.files.get(p);
    return data ? new TextDecoder().decode(data) : null;
  }, path);
}

export async function readJson(page: Page, path: string) {
  const text = await readFile(page, path);
  expect(text, `${path} exists`).not.toBeNull();
  return JSON.parse(text!);
}

export async function start(page: Page) {
  await page.goto('/');
  await page.waitForFunction(() => '__bgds' in window && 'canvas' in (window as unknown as { __bgds: object }).__bgds);
}

export async function newProject(page: Page, name = 'Island Test', unit?: 'Centimetres' | 'Inches') {
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByLabel('Game name').fill(name);
  if (unit) await page.getByRole('dialog').getByRole('radio', { name: unit }).click();
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByTestId('project-name')).toHaveText(name);
}

/** The board as the app holds it. */
export function board(page: Page): Promise<Board> {
  return page.evaluate(() => (window as unknown as { __bgds: Hooks }).__bgds.app.get().board!);
}

/** Counts of everything in a zone. */
export async function counts(page: Page, zone = 0) {
  const z = (await board(page)).zones[zone];
  return z ? { cells: z.cells.length, nodes: z.nodes.length, channels: z.channels.length } : null;
}

/** Where a point on the table (in mm) is on the page. */
export function at(page: Page, p: [number, number]) {
  return page.evaluate((q) => (window as unknown as { __bgds: Hooks }).__bgds.canvas.toPage(q), p);
}

export async function click(page: Page, p: [number, number], options?: { modifiers?: ('Shift' | 'Alt')[] }) {
  const [x, y] = await at(page, p);
  for (const m of options?.modifiers ?? []) await page.keyboard.down(m);
  await page.mouse.click(x, y);
  for (const m of options?.modifiers ?? []) await page.keyboard.up(m);
}

export async function drag(page: Page, from: [number, number], to: [number, number]) {
  const [x0, y0] = await at(page, from);
  const [x1, y1] = await at(page, to);
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 4 });
  await page.mouse.move(x1, y1, { steps: 4 });
  await page.mouse.up();
}

export async function tool(page: Page, name: 'Select' | 'Zone' | 'Cell' | 'Node' | 'Channel') {
  await page.getByRole('button', { name: new RegExp(`^${name} tool`) }).click();
}

/** Draws a zone with the zone tool and names it. */
export async function drawZone(page: Page, name: string, from: [number, number], to: [number, number]) {
  await tool(page, 'Zone');
  await drag(page, from, to);
  const dialog = page.getByRole('dialog', { name: 'New zone' });
  await dialog.getByLabel('Zone name').fill(name);
  await dialog.getByRole('button', { name: 'Make zone' }).click();
  await expect(dialog).toHaveCount(0);
}

export async function save(page: Page) {
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByText('Unsaved changes', { exact: true })).toHaveCount(0);
}

/** Makes a board edit through the app, as the panels do. Fails the test when it is refused. */
export async function editBoard(page: Page, op: Record<string, unknown>) {
  const ok = await page.evaluate((o) => (window as unknown as { __bgds: { board: { edit(op: unknown): boolean } } }).__bgds.board.edit(o), op);
  expect(ok, `edit ${JSON.stringify(op)}`).toBe(true);
}

/** Puts a file in the app's in-memory folders, as if it were on disk. */
export async function writeFile(page: Page, path: string, data: string | number[]) {
  await page.evaluate(
    ([p, d]) => {
      const disk = (window as unknown as { __bgds: { disk: { write(path: string, data: Uint8Array): void } } }).__bgds.disk;
      disk.write(p as string, typeof d === 'string' ? new TextEncoder().encode(d) : new Uint8Array(d as number[]));
    },
    [path, data] as const,
  );
}

/** Answers the in-app path dialog the browser shows for a file picker. */
export async function choosePath(page: Page, title: string, path: string) {
  const dialog = page.getByRole('dialog', { name: title });
  await dialog.getByLabel('Path').fill(path);
  await dialog.getByRole('button', { name: 'Choose' }).click();
  await expect(dialog).toHaveCount(0);
}
