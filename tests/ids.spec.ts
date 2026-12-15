import { expect, test } from '@playwright/test';
import { duplicateIds, idProblem, isValidId, makeId, renameId, type Definition, type ReferenceSchema } from '../src/lib/project/ids';

test('IDs are a kind and a name, lowercase with underscores', () => {
  for (const id of ['card.ocean_city', 'node.sahara', 'type.forest_2', 'zone.a']) expect(isValidId(id)).toBe(true);
  for (const id of ['Card.ocean_city', 'card.Ocean', 'card', 'card.', '.city', 'card.ocean.city', 'card.ocean-city', 'card.2x', 'card ocean']) expect(isValidId(id)).toBe(false);
});

test('IDs made from names are unique', () => {
  const taken = new Set(['card.ocean_city']);
  expect(makeId('card', 'Ocean City', taken)).toBe('card.ocean_city_2');
  expect(makeId('card', 'Équipe Rouge!', taken)).toBe('card.equipe_rouge');
  expect(makeId('node', '3 Rivers', taken)).toBe('node.node_3_rivers');
  expect(makeId('zone', '???', taken)).toBe('zone.zone');
});

test('an ID that is taken, malformed or of another kind is refused', () => {
  const taken = new Set(['card.a']);
  expect(idProblem('card.a', taken)).toContain('already used');
  expect(idProblem('card.A', taken)).toContain('kind and a name');
  expect(idProblem('node.b', taken, 'card')).toContain('card.');
  expect(idProblem('card.b', taken, 'card')).toBeNull();
});

const schema: ReferenceSchema = {
  node: [['type'], ['neighbors']],
  board: [['nodes', '*', 'type'], ['zones', '*']],
};

const defs = (): Definition[] => [
  { path: 'types/forest.json', kind: 'type', data: { id: 'type.forest', name: 'Forest' } },
  { path: 'types/sea.json', kind: 'type', data: { id: 'type.sea', name: 'type.forest' } },
  { path: 'boards/n1.json', kind: 'node', data: { id: 'node.n1', type: 'type.forest', neighbors: ['node.n2'] } },
  { path: 'boards/n2.json', kind: 'node', data: { id: 'node.n2', type: 'type.sea', neighbors: ['node.n1'] } },
  { path: 'boards/main.json', kind: 'board', data: { id: 'board.main', nodes: [{ type: 'type.forest' }, { type: 'type.sea' }], zones: { a: 'type.forest', b: 'zone.x' } } },
];

test('renaming an ID updates every reference the schema declares, and nothing else', () => {
  const result = renameId(defs(), schema, 'type.forest', 'type.woods');
  expect(result.changedPaths.sort()).toEqual(['boards/main.json', 'boards/n1.json', 'types/forest.json']);
  const byPath = Object.fromEntries(result.definitions.map((d) => [d.path, d.data]));
  expect(byPath['types/forest.json'].id).toBe('type.woods');
  expect(byPath['boards/n1.json'].type).toBe('type.woods');
  expect(byPath['boards/main.json']).toEqual({ id: 'board.main', nodes: [{ type: 'type.woods' }, { type: 'type.sea' }], zones: { a: 'type.woods', b: 'zone.x' } });
  // A name that happens to look like the ID is not a reference.
  expect(byPath['types/sea.json'].name).toBe('type.forest');
});

test('renaming updates lists of IDs and leaves the originals untouched', () => {
  const original = defs();
  const result = renameId(original, schema, 'node.n2', 'node.second');
  expect(result.definitions.find((d) => d.path === 'boards/n1.json')!.data.neighbors).toEqual(['node.second']);
  expect(original.find((d) => d.path === 'boards/n1.json')!.data.neighbors).toEqual(['node.n2']);
});

test('a rename to a taken, malformed or other-kind ID is refused', () => {
  expect(() => renameId(defs(), schema, 'type.forest', 'type.sea')).toThrow('already used');
  expect(() => renameId(defs(), schema, 'type.forest', 'Forest')).toThrow();
  expect(() => renameId(defs(), schema, 'type.forest', 'node.forest')).toThrow('type.');
  expect(() => renameId(defs(), schema, 'type.none', 'type.x')).toThrow('does not exist');
});

test('duplicate IDs are found with their files', () => {
  const d = [...defs(), { path: 'types/forest2.json', kind: 'type', data: { id: 'type.forest' } }];
  expect([...duplicateIds(d)]).toEqual([['type.forest', ['types/forest.json', 'types/forest2.json']]]);
});
