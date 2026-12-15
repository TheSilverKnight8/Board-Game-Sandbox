import { expect, test } from '@playwright/test';
import { boardFiles, readBoard, writeBoard } from '../src/lib/board/files';
import { generateGrid, type ChannelOptions, type GridSpec, type NodeOptions } from '../src/lib/board/generate';
import { libraryLayoutBytes, readLibrary } from '../src/lib/board/library';
import { emptyBoard, indexOf, nodeCells, nodePos, type BoardDoc } from '../src/lib/board/model';
import { applyOp, type BoardOp } from '../src/lib/board/ops';
import { formatLength, parseLength } from '../src/lib/board/units';
import { distToSegment } from '../src/lib/board/geometry';
import { bytesToText, textToBytes } from '../src/lib/platform/bytes';

// The board model on its own: made-up boards only (no reference games in this repository).

const noNodes: NodeOptions = { center: false, edge: false, vertex: false, centerType: null, edgeType: null, vertexType: null };
const noLinks: ChannelOptions = { centers: false, centersType: null, diagonal: false, diagonalType: null, edges: false, edgesType: null };

type HexSpec = Extract<GridSpec, { shape: 'hex' }>;

function hex(radius: number, opts: Partial<NodeOptions> = {}, links: Partial<ChannelOptions> = {}, orientation: 'flat' | 'pointy' = 'flat'): HexSpec {
  return { shape: 'hex', orientation, size: 50, layout: 'hexagon', cols: 0, rows: 0, radius, nodes: { ...noNodes, ...opts }, channels: { ...noLinks, ...links } };
}

function rect(cols: number, rows: number, opts: Partial<NodeOptions> = {}, links: Partial<ChannelOptions> = {}, gap = 0): GridSpec {
  return { shape: 'rect', width: 30, height: 30, gap, cols, rows, nodes: { ...noNodes, ...opts }, channels: { ...noLinks, ...links } };
}

function byKind(grid: ReturnType<typeof generateGrid>, key: string) {
  return grid.nodes.find((n) => n.key === key)!.anchor.at;
}

function run(doc: BoardDoc, ...ops: BoardOp[]): BoardDoc {
  for (const op of ops) doc = applyOp(doc, op).doc;
  return doc;
}

const twoZones = () =>
  run(emptyBoard(), { op: 'add-zone', name: 'Main board', rect: { x: 0, y: 0, w: 400, h: 400 } }, { op: 'add-zone', name: 'Player area', rect: { x: 0, y: 450, w: 300, h: 150 } });

test('lengths are shown and typed in centimetres or inches', () => {
  expect(parseLength('2.5', 'cm')).toBe(25);
  expect(parseLength('2,5', 'cm')).toBe(25);
  expect(parseLength('1/8', 'in')).toBeCloseTo(3.175);
  expect(parseLength('2 1/2 in', 'cm')).toBeCloseTo(63.5);
  expect(parseLength('63.5mm', 'in')).toBe(63.5);
  expect(parseLength('3"', 'cm')).toBeCloseTo(76.2);
  expect(parseLength('wide', 'cm')).toBeNull();
  expect(formatLength(25, 'cm')).toBe('2.5 cm');
  expect(formatLength(25.4, 'in')).toBe('1 in');
  expect(formatLength(63.5, 'in', true)).toBe('2.5');
});

test('a hexagon of hexes with nodes on corners and edges has one node per shared corner and edge', () => {
  // 19 hexes in rings around a middle one: 54 corners and 72 edges (V - E + F = 1).
  const g = generateGrid(hex(2, { vertex: true, edge: true }, { edges: true }));
  expect(g.cells).toHaveLength(19);
  const at = (k: string) => g.nodes.filter((n) => n.anchor.at === k).length;
  expect(at('vertex')).toBe(54);
  expect(at('edge')).toBe(72);
  expect(g.channels).toHaveLength(144); // corner to edge node to corner, for each edge
  const pointy = generateGrid(hex(1, { vertex: true }, { edges: true }, 'pointy'));
  expect(pointy.cells).toHaveLength(7);
  expect(pointy.nodes).toHaveLength(24);
  expect(pointy.channels).toHaveLength(30);
});

test('neighbouring hex centres are connected', () => {
  expect(generateGrid(hex(1, { center: true }, { centers: true })).channels).toHaveLength(12);
  expect(generateGrid(hex(2, { center: true }, { centers: true })).channels).toHaveLength(42);
  const offset = generateGrid({ ...hex(0, { center: true }, { centers: true }), layout: 'rect', cols: 3, rows: 2 });
  expect(offset.cells).toHaveLength(6);
  // Three down the columns, and three between each pair of neighbouring columns.
  expect(offset.channels).toHaveLength(9);
});

test('neighbour channels run through the edge nodes on the way', () => {
  // Two squares sharing an edge: centre, shared edge node, centre.
  const pair = generateGrid(rect(2, 1, { center: true, edge: true }, { centers: true, centersType: 'channel_type.path' }));
  expect(pair.nodes).toHaveLength(2 + 7);
  expect(pair.channels).toHaveLength(2);
  const byKey = new Map(pair.nodes.map((n) => [n.key, n]));
  const [first, second] = pair.channels;
  expect(byKey.get(first.from)!.anchor.at).toBe('center');
  expect(byKey.get(first.to)!.anchor.at).toBe('edge');
  expect(second.from).toBe(first.to);
  expect(byKey.get(second.to)!.anchor.at).toBe('center');
  expect(pair.channels.every((c) => c.type === 'channel_type.path')).toBe(true);

  // Across a gap each square has its own edge node, and the channel runs through both.
  const gap = generateGrid(rect(2, 1, { center: true, edge: true }, { centers: true }, 5));
  expect(gap.channels.map((c) => [byKind(gap, c.from), byKind(gap, c.to)])).toEqual([
    ['center', 'edge'],
    ['edge', 'edge'],
    ['edge', 'center'],
  ]);

  // Hexes: each of the 12 neighbouring pairs in one ring becomes two channels.
  const hexes = generateGrid(hex(1, { center: true, edge: true }, { centers: true }));
  expect(hexes.channels).toHaveLength(24);
  expect(hexes.channels.every((c) => [byKind(hexes, c.from), byKind(hexes, c.to)].sort().join() === 'center,edge')).toBe(true);

  // Without edge nodes, neighbours are joined directly, as before.
  expect(generateGrid(rect(2, 1, { center: true }, { centers: true })).channels).toHaveLength(1);
});

test('on a 5 by 5 grid with centre, edge and corner nodes, no channel passes over a node it does not join', () => {
  const doc = run(twoZones(), { op: 'generate', zone: 'zone.main_board', spec: rect(5, 5, { center: true, edge: true, vertex: true }, { centers: true }) });
  const zone = doc.zones[0];
  expect(zone.nodes).toHaveLength(25 + 60 + 36);
  expect(zone.channels).toHaveLength(80);
  const pos = new Map(zone.nodes.map((n) => [n.id, nodePos(zone, n)]));
  for (const c of zone.channels) {
    const a = pos.get(c.from)!;
    const b = pos.get(c.to)!;
    const over = zone.nodes.filter((n) => n.id !== c.from && n.id !== c.to && distToSegment(pos.get(n.id)!, a, b) < 0.01);
    expect(over.map((n) => n.id), c.id).toEqual([]);
  }
});

test('a rectangle grid connects orthogonal and diagonal neighbours, with typed channels', () => {
  const g = generateGrid(rect(8, 8, { center: true, centerType: 'node_type.square' }, { centers: true, centersType: 'channel_type.orthogonal', diagonal: true, diagonalType: 'channel_type.diagonal' }));
  expect(g.cells).toHaveLength(64);
  expect(g.channels.filter((c) => c.type === 'channel_type.orthogonal')).toHaveLength(112);
  expect(g.channels.filter((c) => c.type === 'channel_type.diagonal')).toHaveLength(98);
  expect(g.nodes.every((n) => n.type === 'node_type.square')).toBe(true);
  const corners = generateGrid(rect(8, 8, { vertex: true, edge: true }));
  expect(corners.nodes.filter((n) => n.anchor.at === 'vertex')).toHaveLength(81);
  expect(corners.nodes.filter((n) => n.anchor.at === 'edge')).toHaveLength(144);
  // With a gap, cells share nothing.
  expect(generateGrid(rect(2, 1, { vertex: true }, {}, 5)).nodes).toHaveLength(8);
  expect(() => generateGrid(rect(100, 100))).toThrow('at most');
});

test('a generated grid goes in the middle of its zone, with numbered IDs', () => {
  const doc = run(twoZones(), { op: 'generate', zone: 'zone.main_board', spec: rect(2, 2, { center: true }, { centers: true }) });
  const zone = doc.zones[0];
  expect(zone.cells.map((c) => c.id)).toEqual(['cell.main_board_1', 'cell.main_board_2', 'cell.main_board_3', 'cell.main_board_4']);
  expect(zone.cells[0].points[0]).toEqual([170, 170]);
  expect(zone.channels).toHaveLength(4);
});

test('the board is saved as a logical file and a layout file per zone, and read back the same', () => {
  let doc = run(
    twoZones(),
    { op: 'add-type', kind: 'node', name: 'Land' },
    { op: 'add-type', kind: 'channel', name: 'Path' },
    { op: 'generate', zone: 'zone.main_board', spec: hex(1, { center: true, vertex: true, centerType: 'node_type.land' }, { centers: true, centersType: 'channel_type.path' }) },
    { op: 'add-node', anchor: { at: 'free', pos: [50, 500] } },
  );
  doc = run(doc, { op: 'add-channel', from: 'node.player_area_1', to: 'zone.main_board' }, { op: 'set-channels', ids: ['channel.player_area_1'], shown: false });
  const files = writeBoard(new Map(), doc, new Set());
  expect([...files.keys()].sort()).toEqual([
    'boards/main_board.json',
    'boards/main_board.layout.json',
    'boards/player_area.json',
    'boards/player_area.layout.json',
    'types/channel/path.json',
    'types/node/land.json',
  ]);
  const logical = JSON.parse(bytesToText(files.get('boards/main_board.json')!));
  expect(Object.keys(logical)).toEqual(['id', 'name', 'cells', 'nodes', 'channels']);
  // The middle hex's corner is shared by three hexes, and the logical file says so.
  const middle = doc.zones[0].cells[3];
  const corner = doc.zones[0].nodes.find((n) => n.anchor.at === 'vertex' && nodeCells(doc.zones[0], n).length === 3)!;
  expect(nodeCells(doc.zones[0], corner)).toContain(middle.id);
  expect(logical.nodes.find((n: { id: string }) => n.id === corner.id).cells).toHaveLength(3);
  // The logical file has no shapes or positions; the layout file has no types.
  expect(bytesToText(files.get('boards/main_board.json')!)).not.toContain('points');
  expect(bytesToText(files.get('boards/main_board.layout.json')!)).not.toContain('node_type.land');
  const player = JSON.parse(bytesToText(files.get('boards/player_area.json')!));
  expect(player.channels).toEqual([{ id: 'channel.player_area_1', type: null, from: 'node.player_area_1', to: 'zone.main_board' }]);

  const back = readBoard(files);
  expect(back.broken).toEqual([]);
  expect(back.warnings).toEqual([]);
  expect(boardFiles(back.doc)).toEqual(boardFiles(doc));
  // Writing again changes nothing.
  const again = writeBoard(files, back.doc, new Set());
  for (const [path, data] of again) expect(data).toBe(files.get(path));
});

test('a board file that cannot be read is kept as it is, and its name stays taken', () => {
  const bad = textToBytes('{ not json');
  const files = new Map([
    ['manifest.json', textToBytes('{}')],
    ['boards/coast.json', bad],
    ['boards/coast.layout.json', textToBytes('{}')],
    ['rules/notes.txt', textToBytes('x')],
  ]);
  const load = readBoard(files);
  expect(load.broken.map((b) => b.path)).toEqual(['boards/coast.json', 'boards/coast.layout.json']);
  expect(load.broken[0].problem).toContain('not valid JSON');
  const doc = run(load.doc, { op: 'add-zone', name: 'Coast', rect: { x: 0, y: 0, w: 10, h: 10 } });
  expect(doc.zones[0].id).toBe('zone.coast_2');
  const out = writeBoard(files, doc, new Set(load.broken.map((b) => b.path)));
  expect(out.get('boards/coast.json')).toBe(bad);
  expect(out.has('boards/coast.layout.json')).toBe(true);
  expect(out.has('rules/notes.txt')).toBe(true);
  expect(out.has('boards/coast_2.json')).toBe(true);
});

test('renaming an ID changes every reference to it', () => {
  let doc = run(
    twoZones(),
    { op: 'add-type', kind: 'node', name: 'Land' },
    { op: 'generate', zone: 'zone.main_board', spec: rect(2, 1, { center: true, centerType: 'node_type.land' }, { centers: true }) },
    { op: 'add-channel', from: 'zone.player_area', to: 'node.main_board_1' },
  );
  doc = run(doc, { op: 'rename', from: 'node.main_board_1', to: 'node.harbour' }, { op: 'rename', from: 'cell.main_board_2', to: 'cell.east' }, { op: 'rename', from: 'node_type.land', to: 'node_type.ground' });
  doc = run(doc, { op: 'rename', from: 'zone.player_area', to: 'zone.seat' });
  const all = JSON.stringify(doc);
  for (const old of ['node.main_board_1', 'cell.main_board_2', 'node_type.land', 'zone.player_area']) expect(all).not.toContain(`"${old}"`);
  expect(doc.zones[0].channels[0]).toMatchObject({ from: 'node.harbour' });
  expect(doc.zones[0].nodes[1].anchor).toEqual({ at: 'center', cell: 'cell.east' });
  expect(doc.zones[1].channels[0]).toMatchObject({ from: 'zone.seat', to: 'node.harbour' });
  expect(() => applyOp(doc, { op: 'rename', from: 'node.harbour', to: 'cell.harbour' })).toThrow('must start with "node."');
  expect(() => applyOp(doc, { op: 'rename', from: 'node.harbour', to: 'node.main_board_2' })).toThrow('already used');
});

test('deleting a cell keeps the corner nodes it shares and drops what was only its own', () => {
  let doc = run(twoZones(), { op: 'generate', zone: 'zone.main_board', spec: rect(2, 1, { center: true, vertex: true }, { centers: true }) });
  const z0 = doc.zones[0];
  expect(z0.nodes).toHaveLength(2 + 6);
  doc = run(doc, { op: 'delete', ids: ['cell.main_board_1'] });
  const z = doc.zones[0];
  expect(z.cells.map((c) => c.id)).toEqual(['cell.main_board_2']);
  // The two corners shared with the remaining cell stay, now on it; the other two go, with the centre node and its channel.
  expect(z.nodes.filter((n) => n.anchor.at === 'vertex')).toHaveLength(4);
  expect(z.nodes.every((n) => n.anchor.at === 'free' || n.anchor.cell === 'cell.main_board_2')).toBe(true);
  expect(z.channels).toHaveLength(0);
  const sharedBefore = z0.nodes.filter((n) => n.anchor.at === 'vertex').map((n) => nodePos(z0, n).join(','));
  for (const n of z.nodes.filter((x) => x.anchor.at === 'vertex')) expect(sharedBefore).toContain(nodePos(z, n).join(','));
});

test('channels can end on zones, live in the zone they start from, and go when an end goes', () => {
  let doc = run(twoZones(), { op: 'add-node', anchor: { at: 'free', pos: [100, 100] } }, { op: 'add-node', anchor: { at: 'free', pos: [100, 500] } });
  doc = run(doc, { op: 'add-channel', from: 'node.player_area_1', to: 'node.main_board_1' }, { op: 'add-channel', from: 'zone.main_board', to: 'zone.player_area' });
  expect(doc.zones[1].channels.map((c) => c.id)).toEqual(['channel.player_area_1']);
  expect(doc.zones[0].channels.map((c) => c.to)).toEqual(['zone.player_area']);
  // The same pair again is not a second channel.
  const again = applyOp(doc, { op: 'add-channel', from: 'node.main_board_1', to: 'node.player_area_1' });
  expect(again.doc).toBe(doc);
  expect(again.message).toContain('already connects');
  expect(() => applyOp(doc, { op: 'add-channel', from: 'zone.main_board', to: 'zone.main_board' })).toThrow('two different ends');
  doc = run(doc, { op: 'reverse-channel', id: 'channel.player_area_1' });
  expect(doc.zones[0].channels.map((c) => c.id)).toContain('channel.player_area_1');
  doc = run(doc, { op: 'delete', ids: ['zone.player_area'] });
  expect(doc.zones.flatMap((z) => z.channels)).toHaveLength(0);
});

test('connecting touching cells links their centre nodes, also beside a longer edge', () => {
  // A wide cell above two narrow ones: the narrow ones touch each other and the wide one.
  const doc = run(
    twoZones(),
    { op: 'add-cell', points: [[10, 10], [110, 10], [110, 50], [10, 50]] },
    { op: 'add-cell', points: [[10, 50], [60, 50], [60, 90], [10, 90]] },
    { op: 'add-cell', points: [[60, 50], [110, 50], [110, 90], [60, 90]] },
    { op: 'add-cell', points: [[200, 200], [240, 200], [240, 240], [200, 240]] },
  );
  const r = applyOp(doc, { op: 'connect-touching', ids: ['zone.main_board'] });
  const z = r.doc.zones[0];
  // The fourth cell touches nothing, so it gets no centre node.
  expect(z.nodes.filter((n) => n.anchor.at === 'center')).toHaveLength(3);
  expect(z.channels).toHaveLength(3);
  expect(r.message).toContain('3 channels added');
  expect(applyOp(r.doc, { op: 'connect-touching', ids: ['zone.main_board'] }).message).toContain('No new connections');
});

test('a cell moved into another zone goes with its nodes, and the channels follow', () => {
  let doc = run(twoZones(), { op: 'add-cell', points: [[10, 10], [50, 10], [50, 50], [10, 50]] }, { op: 'add-centre-nodes', ids: ['cell.main_board_1'] });
  doc = run(doc, { op: 'add-node', anchor: { at: 'free', pos: [200, 200] } }, { op: 'add-channel', from: 'node.main_board_1', to: 'node.main_board_2' });
  doc = run(doc, { op: 'move', ids: ['cell.main_board_1'], dx: 0, dy: 480 });
  expect(doc.zones[0].cells).toHaveLength(0);
  expect(doc.zones[1].cells.map((c) => c.id)).toEqual(['cell.main_board_1']);
  expect(doc.zones[1].nodes.map((n) => n.id)).toEqual(['node.main_board_1']);
  expect(doc.zones[1].channels.map((c) => c.id)).toEqual(['channel.main_board_1']);
});

test('a saved layout is placed turned, with new IDs, and survives the library', () => {
  let doc = run(twoZones(), { op: 'add-type', kind: 'node', name: 'Spot' }, { op: 'generate', zone: 'zone.main_board', spec: rect(2, 1, { center: true, centerType: 'node_type.spot' }, { centers: true }) });
  doc = run(doc, { op: 'save-layout', ids: ['cell.main_board_1', 'cell.main_board_2'], name: 'Pair' });
  const layout = doc.layouts[0];
  expect(layout.id).toBe('layout.pair');
  expect(layout.cells).toHaveLength(2);
  expect(layout.channels).toHaveLength(1);
  const placed = applyOp(doc, { op: 'place-layout', layout: 'layout.pair', at: [150, 525], degrees: 90 });
  const area = placed.doc.zones[1];
  expect(area.cells.map((c) => c.id)).toEqual(['cell.player_area_1', 'cell.player_area_2']);
  expect(area.nodes.every((n) => n.type === 'node_type.spot')).toBe(true);
  // Turned a quarter: the pair now runs top to bottom.
  const [a, b] = area.nodes.map((n) => nodePos(area, n));
  expect(Math.abs(a[0] - b[0])).toBeLessThan(1e-6);
  expect(Math.abs(a[1] - b[1])).toBeCloseTo(30);
  expect(() => applyOp(doc, { op: 'place-layout', layout: 'layout.pair', at: [900, 900], degrees: 0 })).toThrow('inside a zone');

  const lib = readLibrary([{ path: 'layouts/pair.json', data: libraryLayoutBytes(layout, doc.nodeTypes) }]);
  expect(lib.broken).toEqual([]);
  expect(lib.layouts[0].layout).toEqual(layout);
  const fresh = run(twoZones(), { op: 'import-layout', layout: lib.layouts[0].layout, types: lib.layouts[0].types });
  expect(fresh.layouts.map((l) => l.id)).toEqual(['layout.pair']);
  expect(fresh.nodeTypes.map((t) => t.id)).toEqual(['node_type.spot']);
});

test('deleting a type leaves its nodes without a type', () => {
  let doc = run(twoZones(), { op: 'add-type', kind: 'node', name: 'Land' }, { op: 'add-node', anchor: { at: 'free', pos: [20, 20] }, type: 'node_type.land' });
  doc = run(doc, { op: 'delete-type', id: 'node_type.land' });
  expect(doc.nodeTypes).toEqual([]);
  expect(doc.zones[0].nodes[0].type).toBeNull();
  expect(indexOf(doc).ids.has('node_type.land')).toBe(false);
});
