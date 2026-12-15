import { useMemo, useState, type ReactNode } from 'react';
import { generateGrid, gridExtent, type ChannelOptions, type GridSpec, type NodeOptions } from '../lib/board/generate';
import type { ChannelType, NodeType, Zone } from '../lib/board/model';
import { formatLength, type Unit } from '../lib/board/units';
import { DialogFrame } from './dialogs';
import { Check, CountField, LengthField } from './fields';
import { Button, Segmented, Select } from './ui';

type Shape = 'hex' | 'rect';

function TypePick({ value, onChange, types, label, disabled }: { value: string | null; onChange: (v: string | null) => void; types: { id: string; name: string }[]; label: string; disabled?: boolean }) {
  return (
    <Select aria-label={label} value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)} className="h-8 rounded-lg py-0 text-[0.8125rem]" wrapperClassName="w-44">
      <option value="">No type</option>
      {types.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </Select>
  );
}

function Row({ children, pick }: { children: ReactNode; pick: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3">
      {children}
      {pick}
    </div>
  );
}

/**
 * The grid generator (SPEC: hex and square grid generators; Caleb: cells plus options).
 * Lays a grid of cells in the middle of a zone and, as chosen, places nodes on their
 * centres, edges and corners and connects neighbours.
 */
export function GridDialog({ zone, unit, nodeTypes, channelTypes, close }: { zone: Zone; unit: Unit; nodeTypes: NodeType[]; channelTypes: ChannelType[]; close: (v: GridSpec | null) => void }) {
  const inch = unit === 'in';
  const [shape, setShape] = useState<Shape>('hex');
  const [orientation, setOrientation] = useState<'flat' | 'pointy'>('flat');
  const [hexLayout, setHexLayout] = useState<'hexagon' | 'rect'>('hexagon');
  const [hexSize, setHexSize] = useState(inch ? 50.8 : 50);
  const [radius, setRadius] = useState(2);
  const [cols, setCols] = useState(6);
  const [rows, setRows] = useState(6);
  const [width, setWidth] = useState(inch ? 25.4 : 25);
  const [height, setHeight] = useState(inch ? 25.4 : 25);
  const [gap, setGap] = useState(0);
  const [nodes, setNodes] = useState<NodeOptions>({ center: true, edge: false, vertex: false, centerType: null, edgeType: null, vertexType: null });
  const [channels, setChannels] = useState<ChannelOptions>({ centers: true, centersType: null, diagonal: false, diagonalType: null, edges: false, edgesType: null });

  const spec: GridSpec =
    shape === 'hex'
      ? { shape: 'hex', orientation, size: hexSize, layout: hexLayout, cols, rows, radius, nodes, channels: { ...channels, diagonal: false } }
      : { shape: 'rect', width, height, gap, cols, rows, nodes, channels };

  const preview = useMemo(() => {
    try {
      const g = generateGrid(spec);
      return { ok: true as const, g, size: gridExtent(g) };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  }, [JSON.stringify(spec)]);

  const setNode = (patch: Partial<NodeOptions>) => {
    const next = { ...nodes, ...patch };
    setNodes(next);
    // Channels need the nodes they join.
    setChannels((c) => ({ ...c, centers: next.center && c.centers, diagonal: next.center && c.diagonal, edges: next.vertex && c.edges }));
  };
  const setChannel = (patch: Partial<ChannelOptions>) => {
    setChannels((c) => ({ ...c, ...patch }));
    if (patch.centers || patch.diagonal) setNodes((n) => ({ ...n, center: true }));
    if (patch.edges) setNodes((n) => ({ ...n, vertex: true }));
  };

  const fmt = (mm: number) => formatLength(mm, unit);
  const tooBig = preview.ok && (preview.size.w > zone.rect.w + 1e-6 || preview.size.h > zone.rect.h + 1e-6);

  return (
    <DialogFrame title={`Generate a grid in ${zone.name}`} className="max-w-2xl">
      <form
        className="mt-4 space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (preview.ok) close(spec);
        }}
      >
        <div className="flex items-center gap-3">
          <Segmented<Shape> value={shape} onChange={setShape} options={[{ value: 'hex', label: 'Hexes' }, { value: 'rect', label: 'Squares and rectangles' }]} />
        </div>

        {shape === 'hex' ? (
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            <div>
              <span className="label-caps text-[0.6875rem] text-muted">Hexes</span>
              <Segmented size="sm" className="mt-1 flex" value={orientation} onChange={setOrientation} options={[{ value: 'flat', label: 'Flat top' }, { value: 'pointy', label: 'Pointy top' }]} />
            </div>
            <div>
              <span className="label-caps text-[0.6875rem] text-muted">Across the flats</span>
              <LengthField label="Hex size across the flats" mm={hexSize} unit={unit} onCommit={setHexSize} className="mt-1" />
            </div>
            <div>
              <span className="label-caps text-[0.6875rem] text-muted">Shape of the grid</span>
              <Segmented size="sm" className="mt-1 flex" value={hexLayout} onChange={setHexLayout} options={[{ value: 'hexagon', label: 'Hexagon' }, { value: 'rect', label: 'Rows and columns' }]} />
            </div>
            {hexLayout === 'hexagon' ? (
              <div>
                <span className="label-caps text-[0.6875rem] text-muted">Rings around the middle</span>
                <CountField label="Rings" value={radius} min={0} max={28} onCommit={setRadius} className="mt-1" />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="label-caps text-[0.6875rem] text-muted">Columns</span>
                  <CountField label="Columns" value={cols} max={60} onCommit={setCols} className="mt-1" />
                </div>
                <div>
                  <span className="label-caps text-[0.6875rem] text-muted">Rows</span>
                  <CountField label="Rows" value={rows} max={60} onCommit={setRows} className="mt-1" />
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-x-3 gap-y-3">
            <div>
              <span className="label-caps text-[0.6875rem] text-muted">Cell width</span>
              <LengthField label="Cell width" mm={width} unit={unit} onCommit={setWidth} className="mt-1" />
            </div>
            <div>
              <span className="label-caps text-[0.6875rem] text-muted">Cell height</span>
              <LengthField label="Cell height" mm={height} unit={unit} onCommit={setHeight} className="mt-1" />
            </div>
            <div>
              <span className="label-caps text-[0.6875rem] text-muted">Gap between</span>
              <LengthField label="Gap between cells" mm={gap} unit={unit} onCommit={setGap} className="mt-1" />
            </div>
            <div>
              <span className="label-caps text-[0.6875rem] text-muted">Columns</span>
              <CountField label="Columns" value={cols} max={60} onCommit={setCols} className="mt-1" />
            </div>
            <div>
              <span className="label-caps text-[0.6875rem] text-muted">Rows</span>
              <CountField label="Rows" value={rows} max={60} onCommit={setRows} className="mt-1" />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <fieldset className="space-y-1">
            <legend className="label-caps mb-1 text-[0.6875rem] text-muted">Nodes on</legend>
            <Row pick={<TypePick label="Centre node type" value={nodes.centerType} onChange={(v) => setNode({ centerType: v })} types={nodeTypes} disabled={!nodes.center} />}>
              <Check checked={nodes.center} onChange={(v) => setNode({ center: v })}>
                Centres
              </Check>
            </Row>
            <Row pick={<TypePick label="Edge node type" value={nodes.edgeType} onChange={(v) => setNode({ edgeType: v })} types={nodeTypes} disabled={!nodes.edge} />}>
              <Check checked={nodes.edge} onChange={(v) => setNode({ edge: v })}>
                Edges
              </Check>
            </Row>
            <Row pick={<TypePick label="Corner node type" value={nodes.vertexType} onChange={(v) => setNode({ vertexType: v })} types={nodeTypes} disabled={!nodes.vertex} />}>
              <Check checked={nodes.vertex} onChange={(v) => setNode({ vertex: v })}>
                Corners
              </Check>
            </Row>
          </fieldset>
          <fieldset className="space-y-1">
            <legend className="label-caps mb-1 text-[0.6875rem] text-muted">Channels</legend>
            <Row pick={<TypePick label="Neighbour channel type" value={channels.centersType} onChange={(v) => setChannel({ centersType: v })} types={channelTypes} disabled={!channels.centers} />}>
              <Check checked={channels.centers} onChange={(v) => setChannel({ centers: v })}>
                {shape === 'rect' ? 'Orthogonal neighbours' : 'Neighbours'}
              </Check>
            </Row>
            {shape === 'rect' && (
              <Row pick={<TypePick label="Diagonal channel type" value={channels.diagonalType} onChange={(v) => setChannel({ diagonalType: v })} types={channelTypes} disabled={!channels.diagonal} />}>
                <Check checked={channels.diagonal} onChange={(v) => setChannel({ diagonal: v })}>
                  Diagonal neighbours
                </Check>
              </Row>
            )}
            <Row pick={<TypePick label="Edge channel type" value={channels.edgesType} onChange={(v) => setChannel({ edgesType: v })} types={channelTypes} disabled={!channels.edges} />}>
              <Check checked={channels.edges} onChange={(v) => setChannel({ edges: v })}>
                Along edges
              </Check>
            </Row>
            <p className="pt-1 text-[0.75rem] text-muted">Neighbours join centre nodes, and along edges joins corner nodes, each through the edge nodes on the way when there are some.</p>
          </fieldset>
        </div>

        <div className="rounded-xl border border-line bg-raised px-3.5 py-2.5 text-[0.875rem]" data-testid="grid-preview">
          {preview.ok ? (
            <>
              {preview.g.cells.length} cells, {preview.g.nodes.length} nodes and {preview.g.channels.length} channels, {fmt(preview.size.w)} by {fmt(preview.size.h)}.{' '}
              <span className={tooBig ? 'text-accent' : 'text-muted'}>
                The zone is {fmt(zone.rect.w)} by {fmt(zone.rect.h)}
                {tooBig ? ', smaller than the grid.' : '.'}
              </span>
            </>
          ) : (
            <span className="text-accent">{preview.error}</span>
          )}
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => close(null)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!preview.ok}>
            Generate
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}
