import { expect, type Page } from '@playwright/test';
import { editBoard, newProject, start } from './helpers';

// A made-up game, "Harbour Run", shared by the playtest tests (Stage 4) and the rules tests
// (Stage 5). Made-up games only.

/**
 * A shared market with a deck (shuffled at the start), a discard pile with a die, and a
 * bank of coins; a player area for each seat with a hand and a purse. The deck deals into
 * the player areas one way; hands play onto the discard pile; purses trade with the bank.
 */
export const HARBOUR: Record<string, unknown>[] = [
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

export async function harbour(page: Page, extra: Record<string, unknown>[] = []) {
  await start(page);
  await newProject(page);
  for (const op of [...HARBOUR, ...extra]) await editBoard(page, op);
  await page.getByTestId('zoom').click();
}

export async function playtest(page: Page, seats = 2, seed = '1234') {
  await page.getByRole('button', { name: 'Playtest', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Playtest' });
  await dialog.getByRole('radio', { name: String(seats), exact: true }).click();
  await dialog.getByLabel('Seed').fill(seed);
  await dialog.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByTestId('play-controls')).toBeVisible();
}

