import { expect, test } from '@playwright/test';
import { readBoard, writeBoard } from '../src/lib/board/files';
import { emptyBoard, indexOf, seatCopyAt, seatCopyId, toSeatCopy, type BoardDoc } from '../src/lib/board/model';
import { applyOp, type BoardOp } from '../src/lib/board/ops';
import { usesOf } from '../src/lib/board/refs';
import { bytesToText, textToBytes } from '../src/lib/platform/bytes';
import { parseCsv, writeCsv } from '../src/lib/things/csv';
import { fingerprint } from '../src/lib/things/files';
import { admits, noRules } from '../src/lib/things/model';

// Things on their own: made-up games only (no reference games in this repository).

function run(doc: BoardDoc, ...ops: BoardOp[]): BoardDoc {
  for (const op of ops) doc = applyOp(doc, op).doc;
  return doc;
}

function files(doc: BoardDoc): Map<string, Uint8Array> {
  return writeBoard(new Map(), doc, new Set());
}

const png = (n: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, n, n + 1, n + 2]);

/** A small made-up game: a zone with two nodes, a card template with two cards, a resource and an image. */
function game(): BoardDoc {
  let doc = run(
    emptyBoard(),
    { op: 'add-zone', name: 'Table', rect: { x: 0, y: 0, w: 300, h: 200 } },
    { op: 'add-node', anchor: { at: 'free', pos: [50, 50] } },
    { op: 'add-node', anchor: { at: 'free', pos: [150, 50] } },
    { op: 'add-template', kind: 'kind.card', name: 'Harbour card' },
    { op: 'add-field', template: 'template.harbour_card', name: 'Cost', type: 'number' },
    { op: 'add-field', template: 'template.harbour_card', name: 'Picture', type: 'image' },
    { op: 'add-component', template: 'template.harbour_card', name: 'Lighthouse' },
    { op: 'add-component', template: 'template.harbour_card', name: 'Old pier' },
    { op: 'add-resource', name: 'Shells' },
    { op: 'import-assets', files: [{ name: 'wave.png', data: png(1) }] },
  );
  doc = run(
    doc,
    { op: 'set-component', id: 'card.lighthouse', copies: 3, tags: 'Tall, coastal', values: { cost: '4', picture: 'asset.wave' } },
    { op: 'set-component', id: 'card.old_pier', values: { cost: '2, or "free"' } },
    { op: 'add-element', template: 'template.harbour_card', face: 'front', type: 'image', asset: 'asset.wave' },
    { op: 'add-element', template: 'template.harbour_card', face: 'front', type: 'text' },
    { op: 'set-elements', template: 'template.harbour_card', face: 'front', ids: ['e2'], patch: { text: '{name}: {cost}' } },
  );
  return doc;
}

test('CSV is read and written with quotes, commas, line breaks and other separators', () => {
  expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n"two\nlines",\n')).toEqual([
    ['a', 'b'],
    ['x, y', 'say "hi"'],
    ['two\nlines', ''],
  ]);
  expect(parseCsv('﻿id;name\ncard.a;A\n\n')).toEqual([
    ['id', 'name'],
    ['card.a', 'A'],
  ]);
  expect(() => parseCsv('a\n"open')).toThrow('never ends');
  const rows = [['id', 'text'], ['card.a', ' padded '], ['card.b', 'a "quote", and a comma']];
  expect(parseCsv(writeCsv(rows))).toEqual(rows);
});

test('templates, tables, kinds, resources, assets and the starting setup are saved and read back the same', () => {
  let doc = game();
  doc = run(
    doc,
    { op: 'add-kind', name: 'Ship' },
    { op: 'add-template', kind: 'kind.ship', name: 'Ship' },
    { op: 'add-component', template: 'template.ship', name: 'Little boat' },
    { op: 'add-start', node: 'node.table_1', thing: { component: 'card.lighthouse', copies: 2, face: 'back', owner: null } },
    { op: 'add-start', node: 'node.table_1', thing: { template: 'template.ship', face: null, owner: 2 } },
    { op: 'set-limit', node: 'node.table_2', resource: 'resource.shells', limit: { min: 0, max: 20 } },
    { op: 'set-start', node: 'node.table_2', resources: { 'resource.shells': 5 } },
    { op: 'set-zone', id: 'zone.table', perSeat: true, art: 'asset.wave' },
    { op: 'move', ids: [seatCopyId('zone.table', 2)], dx: 0, dy: 300 },
  );
  const out = files(doc);
  const text = (p: string) => bytesToText(out.get(p)!);
  expect([...out.keys()].sort()).toEqual([
    'assets/assets.json',
    'assets/wave.png',
    'boards/table.json',
    'boards/table.layout.json',
    'boards/table.start.json',
    'tables/harbour_card.csv',
    'tables/ship.csv',
    'templates/harbour_card.json',
    'templates/ship.json',
    'types/kind/ship.json',
    'types/resource/shells.json',
  ]);
  expect(text('tables/harbour_card.csv')).toBe('id,name,copies,tags,visibility,cost,picture\ncard.lighthouse,Lighthouse,3,tall coastal,,4,asset.wave\ncard.old_pier,Old pier,1,,,"2, or ""free""",\n');
  expect(JSON.parse(text('boards/table.start.json'))).toEqual({
    zone: 'zone.table',
    nodes: [
      { node: 'node.table_1', things: [{ component: 'card.lighthouse', copies: 2, face: 'back' }, { template: 'template.ship', owner: 2 }] },
      { node: 'node.table_2', resources: { 'resource.shells': 5 } },
    ],
  });
  expect(JSON.parse(text('boards/table.json')).nodes[1].limits).toEqual({ 'resource.shells': [0, 20] });
  expect(JSON.parse(text('boards/table.json')).per_seat).toBe(true);
  expect(JSON.parse(text('boards/table.layout.json')).seat_copies).toEqual([[320, 300, 0]]);

  const back = readBoard(out);
  expect(back.broken).toEqual([]);
  expect(back.warnings).toEqual([]);
  expect(back.doc).toEqual(doc);
  // Written again, every file is the same, byte for byte.
  const again = writeBoard(out, back.doc, new Set());
  for (const [p, data] of again) expect(data).toBe(out.get(p));
});

test('a project from Stage 2 keeps its board files as they were', () => {
  const doc = run(emptyBoard(), { op: 'add-zone', name: 'Plain', rect: { x: 0, y: 0, w: 100, h: 100 } }, { op: 'add-node', anchor: { at: 'free', pos: [10, 10] } }, { op: 'add-type', kind: 'node' });
  const out = files(doc);
  expect(JSON.parse(bytesToText(out.get('boards/plain.json')!))).toEqual({ id: 'zone.plain', name: 'Plain', cells: [], nodes: [{ id: 'node.plain_1', name: '', type: null, cells: [] }], channels: [] });
  expect(Object.keys(JSON.parse(bytesToText(out.get('types/node/new_node_type.json')!)))).toEqual(['id', 'name', 'color']);
  expect(out.has('boards/plain.start.json')).toBe(false);
  expect(out.has('assets/assets.json')).toBe(false);
});

test('a template that cannot be read is kept with its table; a CSV with no template is left alone', () => {
  const out = files(game());
  out.set('templates/harbour_card.json', textToBytes('{ broken'));
  out.set('tables/notes.csv', textToBytes('a,b\n1,2\n'));
  const r = readBoard(out);
  expect(r.broken.map((b) => b.path).sort()).toEqual(['tables/harbour_card.csv', 'templates/harbour_card.json']);
  expect(r.doc.templates).toEqual([]);
  expect(r.doc.reserved).toContain('template.harbour_card');
  expect(r.doc.reserved).toContain('template.notes');
  // A new template named Notes does not take the stray table's file.
  const doc = run(r.doc, { op: 'add-template', kind: 'kind.card', name: 'Notes' });
  expect(doc.templates[0].id).toBe('template.notes_2');
  const written = writeBoard(out, doc, new Set(r.broken.map((b) => b.path)));
  expect(bytesToText(written.get('tables/notes.csv')!)).toBe('a,b\n1,2\n');
  expect(bytesToText(written.get('templates/harbour_card.json')!)).toBe('{ broken');
});

test('a table with a bad row is refused with the row named; extra columns are kept', () => {
  const out = files(game());
  out.set('tables/harbour_card.csv', textToBytes('id,name,cost,notes\ncard.a,A,1,keep me\ntile.b,B,2,\n'));
  expect(readBoard(out).broken[0].problem).toContain('Row 3: tile.b is not a card ID');
  out.set('tables/harbour_card.csv', textToBytes('id,name,cost,notes\ncard.a,A,1,keep me\n'));
  const r = readBoard(out);
  expect(r.warnings.some((w) => w.includes('not fields (notes)'))).toBe(true);
  const again = files(r.doc);
  expect(bytesToText(again.get('tables/harbour_card.csv')!)).toBe('id,name,copies,tags,visibility,cost,picture,notes\ncard.a,A,1,,,1,,keep me\n');
});

test('an asset file renamed outside the app is found again by its bytes; new files get IDs', () => {
  const out = files(game());
  const bytes = out.get('assets/wave.png')!;
  out.delete('assets/wave.png');
  out.set('assets/art/sea wave.png', bytes);
  out.set('assets/font/Grand.ttf', new Uint8Array([1, 2, 3]));
  out.set('assets/readme.txt', textToBytes('not an asset'));
  const r = readBoard(out);
  expect(r.doc.assets.map((a) => [a.id, a.file])).toEqual([
    ['asset.wave', 'art/sea wave.png'],
    ['asset.grand', 'font/Grand.ttf'],
  ]);
  expect(r.warnings.some((w) => w.includes('was moved or renamed'))).toBe(true);
  // The template still shows the same asset.
  expect(r.doc.templates[0].faces[0].elements[0]).toMatchObject({ type: 'image', asset: 'asset.wave' });
  const written = writeBoard(out, r.doc, new Set());
  expect(bytesToText(written.get('assets/readme.txt')!)).toBe('not an asset');
  expect(JSON.parse(bytesToText(written.get('assets/assets.json')!)).assets.map((a: { file: string }) => a.file)).toEqual(['art/sea wave.png', 'font/Grand.ttf']);
});

test('importing assets skips files already there and files that are not assets', () => {
  const r = applyOp(game(), { op: 'import-assets', files: [{ name: 'again.png', data: png(1) }, { name: 'wave.png', data: png(9) }, { name: 'notes.txt', data: png(3) }] });
  expect(r.doc.assets.map((a) => [a.id, a.file])).toEqual([
    ['asset.wave', 'wave.png'],
    ['asset.wave_2', 'wave 2.png'],
  ]);
  expect(r.message).toContain('Already in the project: again.png (asset.wave)');
  expect(r.message).toContain('notes.txt');
  expect(fingerprint(png(1))).toMatch(/^[0-9a-f]{14}$/);
});

test('renames reach every reference: components, assets, resources and kinds', () => {
  let doc = run(
    game(),
    { op: 'add-start', node: 'node.table_1', thing: { component: 'card.lighthouse', copies: 1, face: null, owner: null } },
    { op: 'add-type', kind: 'node' },
    { op: 'set-type', id: 'node_type.new_node_type', allow: { kinds: [], components: ['card.lighthouse'], tags: [] }, block: noRules() },
    { op: 'set-zone', id: 'zone.table', art: 'card.lighthouse' },
    { op: 'set-resource', id: 'resource.shells', icon: 'asset.wave' },
    { op: 'set-limit', node: 'node.table_2', resource: 'resource.shells', limit: { min: 0, max: null } },
  );
  doc = run(doc, { op: 'rename', from: 'card.lighthouse', to: 'card.beacon' }, { op: 'rename', from: 'asset.wave', to: 'asset.sea' }, { op: 'rename', from: 'resource.shells', to: 'resource.pearls' });
  const t = doc.templates[0];
  expect(t.components[0]).toMatchObject({ id: 'card.beacon', values: { picture: 'asset.sea' } });
  expect(t.faces[0].elements[0]).toMatchObject({ asset: 'asset.sea' });
  expect(doc.zones[0].nodes[0].things[0]).toMatchObject({ component: 'card.beacon' });
  expect(doc.zones[0].nodes[1].limits).toEqual({ 'resource.pearls': { min: 0, max: null } });
  expect(doc.zones[0].art).toBe('card.beacon');
  expect(doc.nodeTypes[0].allow.components).toEqual(['card.beacon']);
  expect(doc.resources[0]).toMatchObject({ id: 'resource.pearls', icon: 'asset.sea' });
  expect(() => applyOp(doc, { op: 'rename', from: 'card.beacon', to: 'tile.beacon' })).toThrow('must start with "card."');
  expect(() => applyOp(doc, { op: 'rename', from: 'kind.card', to: 'kind.playing_card' })).toThrow('built-in');

  doc = run(doc, { op: 'add-kind', name: 'Ship' }, { op: 'add-template', kind: 'kind.ship', name: 'Fleet' }, { op: 'add-component', template: 'template.fleet', name: 'Sloop' });
  doc = run(doc, { op: 'add-start', node: 'node.table_2', thing: { component: 'ship.sloop', copies: 1, face: null, owner: null } }, { op: 'rename', from: 'kind.ship', to: 'kind.boat' });
  expect(doc.templates[1].kind).toBe('kind.boat');
  expect(doc.templates[1].components[0].id).toBe('boat.sloop');
  expect(doc.zones[0].nodes[1].things[0]).toMatchObject({ component: 'boat.sloop' });
  expect(() => applyOp(doc, { op: 'add-kind', name: 'Zone' })).toThrow('cannot be a kind');
});

test('deleting a component, a resource or an asset drops what pointed at it', () => {
  let doc = run(
    game(),
    { op: 'add-start', node: 'node.table_1', thing: { component: 'card.lighthouse', copies: 1, face: null, owner: null } },
    { op: 'set-start', node: 'node.table_2', resources: { 'resource.shells': 3 } },
  );
  expect(usesOf(doc, 'asset.wave')).toBe(2);
  doc = run(doc, { op: 'delete-components', ids: ['card.lighthouse'] }, { op: 'delete-resource', id: 'resource.shells' }, { op: 'delete-asset', id: 'asset.wave' });
  expect(doc.zones[0].nodes[0].things).toEqual([]);
  expect(doc.zones[0].nodes[1].resources).toEqual({});
  expect(doc.templates[0].faces[0].elements[0]).toMatchObject({ asset: null });
  expect(files(doc).has('assets/wave.png')).toBe(false);
  expect(() => applyOp(doc, { op: 'delete-kind', id: 'kind.card' })).toThrow('built-in');
});

test('a node type allows and blocks kinds, components and tags; a block wins', () => {
  expect(admits(noRules(), noRules(), 'kind.card', 'card.a', [])).toBe(true);
  expect(admits({ kinds: ['kind.piece'], components: [], tags: [] }, noRules(), 'kind.card', 'card.a', [])).toBe(false);
  expect(admits({ kinds: [], components: [], tags: ['coastal'] }, noRules(), 'kind.card', 'card.a', ['coastal'])).toBe(true);
  expect(admits({ kinds: ['kind.card'], components: [], tags: [] }, { kinds: [], components: ['card.a'], tags: [] }, 'kind.card', 'card.a', [])).toBe(false);

  const doc = run(game(), { op: 'add-type', kind: 'node', name: 'Harbour' }, { op: 'set-type', id: 'node_type.harbour', holds: 'spread', block: { kinds: [], components: [], tags: ['tall'] } }, { op: 'set-nodes', ids: ['node.table_1'], type: 'node_type.harbour' });
  expect(() => applyOp(doc, { op: 'add-start', node: 'node.table_1', thing: { component: 'card.lighthouse', copies: 1, face: null, owner: null } })).toThrow('Harbour nodes do not take Lighthouse');
  const ok = applyOp(doc, { op: 'add-start', node: 'node.table_1', thing: { component: 'card.old_pier', copies: 1, face: null, owner: null } });
  expect(ok.doc.zones[0].nodes[0].things).toHaveLength(1);
  // Adding the same again adds copies to the entry.
  const twice = applyOp(ok.doc, { op: 'add-start', node: 'node.table_1', thing: { component: 'card.old_pier', copies: 2, face: null, owner: null } });
  expect(twice.doc.zones[0].nodes[0].things).toEqual([{ component: 'card.old_pier', copies: 3, face: null, owner: null }]);
  expect(indexOf(doc).nodeTypes.get('node_type.harbour')?.holds).toBe('spread');
});

test('starting counts keep inside a node’s limits', () => {
  const doc = run(game(), { op: 'set-limit', node: 'node.table_1', resource: 'resource.shells', limit: { min: 0, max: 10 } });
  expect(() => applyOp(doc, { op: 'set-start', node: 'node.table_1', resources: { 'resource.shells': 11 } })).toThrow('above');
  expect(() => applyOp(doc, { op: 'set-limit', node: 'node.table_1', resource: 'resource.shells', limit: { min: 5, max: 1 } })).toThrow('above the highest');
  const cleared = run(doc, { op: 'set-limit', node: 'node.table_1', resource: 'resource.shells', limit: { min: null, max: null } });
  expect(cleared.zones[0].nodes[0].limits).toEqual({});
});

test('a CSV import updates rows by ID, adds the rest, and makes fields of new columns', () => {
  const r = applyOp(game(), {
    op: 'import-table',
    template: 'template.harbour_card',
    rows: parseCsv('ID,Name,Cost,Points,Copies\ncard.lighthouse,Lighthouse,9,,\n,Rope walk,1,3,2\ncard.new_one,,0,1,\n,,,,\n'),
  });
  const t = r.doc.templates[0];
  expect(t.fields.map((f) => [f.key, f.type])).toEqual([
    ['cost', 'number'],
    ['picture', 'image'],
    ['points', 'number'],
  ]);
  expect(t.components.map((c) => [c.id, c.copies, c.values.cost])).toEqual([
    ['card.lighthouse', 3, '9'],
    ['card.old_pier', 1, '2, or "free"'],
    ['card.rope_walk', 2, '1'],
    ['card.new_one', 1, '0'],
  ]);
  expect(t.components[0].values.picture).toBe('asset.wave');
  expect(r.message).toContain('2 rows added, 1 updated, 1 empty skipped');
  expect(r.message).toContain('New fields: Points');
});

test('renaming a field key or a face carries its text, values and starting faces with it', () => {
  let doc = run(game(), { op: 'add-start', node: 'node.table_1', thing: { component: 'card.lighthouse', copies: 1, face: 'back', owner: null } });
  doc = run(doc, { op: 'set-field', template: 'template.harbour_card', key: 'cost', newKey: 'price' }, { op: 'set-face', template: 'template.harbour_card', face: 'back', name: 'reverse' });
  const t = doc.templates[0];
  expect(t.faces[0].elements[1]).toMatchObject({ text: '{name}: {price}' });
  expect(t.components[0].values.price).toBe('4');
  expect(t.components[0].values.cost).toBeUndefined();
  expect(doc.zones[0].nodes[0].things[0].face).toBe('reverse');
  expect(() => applyOp(doc, { op: 'set-field', template: 'template.harbour_card', key: 'price', newKey: 'name' })).toThrow('built-in');
  doc = run(doc, { op: 'delete-face', template: 'template.harbour_card', face: 'reverse' });
  expect(doc.zones[0].nodes[0].things[0].face).toBeNull();
  expect(() => applyOp(doc, { op: 'delete-face', template: 'template.harbour_card', face: 'front' })).toThrow('at least one face');
});

test('changing a template’s kind gives its components IDs of the new kind', () => {
  const doc = run(game(), { op: 'add-start', node: 'node.table_1', thing: { component: 'card.old_pier', copies: 1, face: null, owner: null } }, { op: 'set-template', id: 'template.harbour_card', kind: 'kind.tile' });
  expect(doc.templates[0].components.map((c) => c.id)).toEqual(['tile.lighthouse', 'tile.old_pier']);
  expect(doc.zones[0].nodes[0].things[0]).toMatchObject({ component: 'tile.old_pier' });
});

test('a die starts with six faces numbered 1 to 6; a card with a front and a back', () => {
  const doc = run(emptyBoard(), { op: 'add-template', kind: 'kind.die', name: 'Die' }, { op: 'add-template', kind: 'kind.card', name: 'Deck' });
  expect(doc.templates[0].faces.map((f) => f.name)).toEqual(['1', '2', '3', '4', '5', '6']);
  expect(doc.templates[0].faces[0].elements[0]).toMatchObject({ type: 'text', text: '{face}' });
  expect(doc.templates[1].faces.map((f) => f.name)).toEqual(['front', 'back']);
  expect(doc.templates[1].size).toEqual({ w: 63, h: 88 });
});

test('a per-seat zone’s copies sit beside it until moved, and can be turned', () => {
  let doc = run(emptyBoard(), { op: 'add-zone', name: 'Mat', rect: { x: 0, y: 0, w: 100, h: 50 } }, { op: 'set-zone', id: 'zone.mat', perSeat: true });
  const z = () => doc.zones[0];
  expect(seatCopyAt(z(), 2)).toEqual({ x: 120, y: 0, degrees: 0 });
  expect(seatCopyAt(z(), 3)).toEqual({ x: 240, y: 0, degrees: 0 });
  doc = run(doc, { op: 'move', ids: [seatCopyId('zone.mat', 3)], dx: 0, dy: 100 }, { op: 'rotate', ids: [seatCopyId('zone.mat', 3)], degrees: 90 });
  expect(z().seatCopies).toEqual([
    { x: 120, y: 0, degrees: 0 },
    { x: 240, y: 100, degrees: 90 },
  ]);
  expect(seatCopyAt(z(), 4)).toEqual({ x: 360, y: 100, degrees: 0 });
  const p = toSeatCopy(z(), 3, [0, 0]);
  expect(p[0]).toBeCloseTo(315);
  expect(p[1]).toBeCloseTo(75);
});
