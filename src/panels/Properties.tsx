import type { ReactNode } from 'react';
import { ArrowLeftRight, Copy, FileCode2, Grid3x3, LayoutTemplate, Library, Link2, Plus, Trash2, Waypoints } from 'lucide-react';
import { formatBytes } from '../lib/actions';
import { formatLength, UNIT_LABEL, type Unit } from '../lib/board/units';
import type { BoardOp } from '../lib/board/ops';
import type { PanelView } from '../lib/store';
import { Check, ColorField, Field, IdField, LengthField, TextField } from '../components/fields';
import { Segmented } from '../components/ui';
import { usePanel } from './context';
import { Act, Actions, idProblemLocal, Mono, Path, Ref, RulesAct, TypeSelect, XY } from './parts';
import { AllowBlock, ElementsDetail, HoldsField, NodeStart, PerSeatField, PlayersDetail, SeatCopyDetail, ThingDetail, ZoneArtField } from './ThingProperties';
import { GameEndDetail, ShuffleNodeField, ShuffleTypeField, StageDetail } from './TimeProperties';
import { PlayDetail } from './PlayProperties';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function BoardDetail({ view }: { view: PanelView }) {
  const { dispatch } = usePanel();
  const d = view.detail!;
  const b = view.board!;
  const unit = view.unit;
  const op = (o: BoardOp) => dispatch({ type: 'edit', op: o });
  const rename = (from: string) => (to: string) => op({ op: 'rename', from, to });
  const fmt = (mm: number) => formatLength(mm, unit);

  switch (d.kind) {
    case 'zone':
      return (
        <>
          <h3 className="text-lg">Zone</h3>
          <Field label="Name">
            <TextField label="Zone name" value={d.name} onCommit={(name) => op({ op: 'set-zone', id: d.id, name })} />
          </Field>
          <Field label="ID">
            <IdField id={d.id} onRename={rename(d.id)} problem={(to) => idProblemLocal(d.id, to)} />
          </Field>
          <Field label="Size on the table" hint="Its physical size: a board, a player mat, an area of the table.">
            <XY x={d.rect.w} y={d.rect.h} unit={unit} labels={['Zone width', 'Zone height']} onCommit={(w, h) => w > 0 && h > 0 && op({ op: 'set-zone', id: d.id, rect: { ...d.rect, w, h } })} />
          </Field>
          <Field label="Position (top-left corner)">
            <XY x={d.rect.x} y={d.rect.y} unit={unit} labels={['Zone left', 'Zone top']} onCommit={(x, y) => op({ op: 'set-zone', id: d.id, rect: { ...d.rect, x, y } })} />
          </Field>
          <Field label="Holds">
            {plural(d.cells, 'cell')}, {plural(d.nodes, 'node')}, {plural(d.channels, 'channel')} starting here
          </Field>
          {view.things && (
            <>
              <PerSeatField value={d.perSeat} seats={view.things.players.max} onChange={(perSeat) => op({ op: 'set-zone', id: d.id, perSeat })} />
              <ZoneArtField value={d.art} onChange={(art) => op({ op: 'set-zone', id: d.id, art })} />
            </>
          )}
          <Actions>
            <Act onClick={() => dispatch({ type: 'generate', zone: d.id })}>
              <Grid3x3 className="size-3.5" /> Generate a grid…
            </Act>
            <Act onClick={() => op({ op: 'duplicate', ids: [d.id], dx: d.rect.w + view.snap * 2, dy: 0 })} title="Cmd+D">
              <Copy className="size-3.5" /> Duplicate
            </Act>
            {d.cells > 1 && (
              <Act onClick={() => op({ op: 'connect-touching', ids: [d.id] })} title="Adds channels between the centre nodes of cells that share an edge">
                <Link2 className="size-3.5" /> Connect touching cells
              </Act>
            )}
            {d.cells + d.nodes > 0 && (
              <Act onClick={() => dispatch({ type: 'save-layout', ids: [d.id] })}>
                <LayoutTemplate className="size-3.5" /> Save contents as a layout…
              </Act>
            )}
            <Act danger onClick={() => op({ op: 'delete', ids: [d.id] })}>
              <Trash2 className="size-3.5" /> Delete
            </Act>
          </Actions>
        </>
      );

    case 'cell':
      return (
        <>
          <h3 className="text-lg">Cell</h3>
          <Field label="ID">
            <IdField id={d.id} onRename={rename(d.id)} problem={(to) => idProblemLocal(d.id, to)} />
          </Field>
          <Field label="Zone">
            <Ref id={d.zone} label={d.zoneName} />
          </Field>
          <Field label="Shape">
            {d.corners} corners, {fmt(d.size.w)} by {fmt(d.size.h)}
          </Field>
          <Field label="Colour" hint={d.fill === null ? 'Taken from its centre node’s type.' : undefined}>
            <ColorField value={d.fill} allowNone noneLabel="From its type" onChange={(fill) => op({ op: 'set-cells', ids: [d.id], fill })} />
          </Field>
          <Field label="Nodes on it">
            {d.nodes.length === 0 ? (
              <span className="text-muted">None</span>
            ) : (
              <div className="flex flex-wrap gap-x-2 gap-y-1">
                {d.nodes.map((n) => (
                  <Ref key={n} id={n} />
                ))}
              </div>
            )}
          </Field>
          <Actions>
            {!d.centreNode && (
              <Act onClick={() => op({ op: 'add-centre-nodes', ids: [d.id] })}>
                <Plus className="size-3.5" /> Add a centre node
              </Act>
            )}
            <Act onClick={() => dispatch({ type: 'save-layout', ids: [d.id] })}>
              <LayoutTemplate className="size-3.5" /> Save as a layout…
            </Act>
            <Act danger onClick={() => op({ op: 'delete', ids: [d.id] })}>
              <Trash2 className="size-3.5" /> Delete
            </Act>
          </Actions>
        </>
      );

    case 'node':
      return (
        <>
          <h3 className="text-lg">Node</h3>
          <Field label="ID">
            <IdField id={d.id} onRename={rename(d.id)} problem={(to) => idProblemLocal(d.id, to)} />
          </Field>
          <Field label="Name" hint="Optional, such as a city's name.">
            <TextField label="Node name" value={d.name} onCommit={(name) => op({ op: 'set-nodes', ids: [d.id], name })} />
          </Field>
          <Field label="Type">
            <TypeSelect label="Node type" value={d.type} types={b.nodeTypes} onChange={(type) => op({ op: 'set-nodes', ids: [d.id], type })} />
          </Field>
          <Field label="Zone">
            <Ref id={d.zone} label={d.zoneName} />
          </Field>
          <Field label="Placement">{d.placement}</Field>
          {d.free && (
            <Field label="Position">
              <XY x={d.pos[0]} y={d.pos[1]} unit={unit} labels={['Node x', 'Node y']} onCommit={(x, y) => op({ op: 'move', ids: [d.id], dx: x - d.pos[0], dy: y - d.pos[1] })} />
            </Field>
          )}
          <Field label="On cells" hint="The logical layout: the cells this node sits on.">
            {d.cells.length === 0 ? (
              <span className="text-muted">None</span>
            ) : (
              <div className="flex flex-wrap gap-x-2 gap-y-1">
                {d.cells.map((c) => (
                  <Ref key={c} id={c} />
                ))}
              </div>
            )}
          </Field>
          <Field label="Channels">
            {d.channels.length === 0 ? (
              <span className="text-muted">None</span>
            ) : (
              <ul className="space-y-0.5">
                {d.channels.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-1.5">
                    <Ref id={c.id} /> <span className="text-muted">to</span> <Ref id={c.other.id} label={c.other.label} />
                  </li>
                ))}
              </ul>
            )}
          </Field>
          {view.things && <NodeStart node={d.id} holds={d.holds} perSeat={d.perSeat} things={d.things} resources={d.resources} limits={d.limits} />}
          {view.things && <ShuffleNodeField value={d.shuffle} typeValue={d.typeShuffle} onChange={(shuffle) => op({ op: 'set-start', node: d.id, shuffle })} />}
          <Actions>
            <Act danger onClick={() => op({ op: 'delete', ids: [d.id] })}>
              <Trash2 className="size-3.5" /> Delete
            </Act>
          </Actions>
        </>
      );

    case 'seat-copy':
      return <SeatCopyDetail view={view} />;

    case 'channel':
      return (
        <>
          <h3 className="text-lg">Channel</h3>
          <Field label="ID">
            <IdField id={d.id} onRename={rename(d.id)} problem={(to) => idProblemLocal(d.id, to)} />
          </Field>
          <Field label="Type">
            <TypeSelect label="Channel type" value={d.type} types={b.channelTypes} onChange={(type) => op({ op: 'set-channels', ids: [d.id], type })} />
          </Field>
          <Field label={d.oneWay ? 'One way, from' : 'Between'}>
            <div className="flex flex-wrap items-center gap-1.5">
              <Ref id={d.from.id} label={d.from.label} />
              <span className="text-muted">{d.oneWay ? 'to' : 'and'}</span>
              <Ref id={d.to.id} label={d.to.label} />
            </div>
          </Field>
          {d.crossZone && <p className="text-[0.8125rem] text-muted">It connects two zones.</p>}
          <Field label="What players see">
            <Check checked={d.shown} onChange={(shown) => op({ op: 'set-channels', ids: [d.id], shown })}>
              Drawn on the board
            </Check>
          </Field>
          <Actions>
            <Act onClick={() => op({ op: 'reverse-channel', id: d.id })} title="Swaps its two ends">
              <ArrowLeftRight className="size-3.5" /> Reverse
            </Act>
            <Act danger onClick={() => op({ op: 'delete', ids: [d.id] })}>
              <Trash2 className="size-3.5" /> Delete
            </Act>
          </Actions>
        </>
      );

    case 'many': {
      const all = [...d.zones, ...d.cells, ...d.nodes, ...d.channels];
      const parts = [d.zones.length && plural(d.zones.length, 'zone'), d.cells.length && plural(d.cells.length, 'cell'), d.nodes.length && plural(d.nodes.length, 'node'), d.channels.length && plural(d.channels.length, 'channel')].filter(Boolean);
      return (
        <>
          <h3 className="text-lg">Selection</h3>
          <Field label="Selected">{parts.join(', ')}</Field>
          {d.nodes.length > 0 && (
            <Field label={`Type of the ${plural(d.nodes.length, 'node')}`}>
              <TypeSelect label="Type of the selected nodes" value={d.nodeType === 'mixed' ? null : d.nodeType} mixed={d.nodeType === 'mixed'} types={b.nodeTypes} onChange={(type) => op({ op: 'set-nodes', ids: d.nodes, type })} />
            </Field>
          )}
          {d.channels.length > 0 && (
            <Field label={`Type of the ${plural(d.channels.length, 'channel')}`}>
              <TypeSelect label="Type of the selected channels" value={d.channelType === 'mixed' ? null : d.channelType} mixed={d.channelType === 'mixed'} types={b.channelTypes} onChange={(type) => op({ op: 'set-channels', ids: d.channels, type })} />
            </Field>
          )}
          {d.cells.length > 0 && (
            <Field label="Colour of the cells">
              <ColorField value={null} allowNone noneLabel="From their types" onChange={(fill) => op({ op: 'set-cells', ids: d.cells, fill })} />
            </Field>
          )}
          <Actions>
            {d.cells.length > 0 && (
              <Act onClick={() => op({ op: 'add-centre-nodes', ids: d.cells })}>
                <Plus className="size-3.5" /> Add centre nodes
              </Act>
            )}
            {d.cells.length + d.zones.length > 0 && (
              <Act onClick={() => op({ op: 'connect-touching', ids: [...d.zones, ...d.cells] })} title="Adds channels between the centre nodes of cells that share an edge">
                <Link2 className="size-3.5" /> Connect touching cells
              </Act>
            )}
            {d.cells.length + d.nodes.length + d.zones.length > 0 && (
              <Act onClick={() => dispatch({ type: 'save-layout', ids: all })}>
                <LayoutTemplate className="size-3.5" /> Save as a layout…
              </Act>
            )}
            <Act onClick={() => op({ op: 'duplicate', ids: all, dx: view.snap * 2, dy: view.snap * 2 })} title="Cmd+D">
              <Copy className="size-3.5" /> Duplicate
            </Act>
            <Act danger onClick={() => op({ op: 'delete', ids: all })}>
              <Trash2 className="size-3.5" /> Delete
            </Act>
          </Actions>
        </>
      );
    }

    case 'node-type':
      return (
        <>
          <h3 className="text-lg">Node type</h3>
          <Field label="Name">
            <TextField label="Type name" value={d.name} onCommit={(name) => op({ op: 'set-type', id: d.id, name })} />
          </Field>
          <Field label="ID">
            <IdField id={d.id} onRename={rename(d.id)} problem={(to) => idProblemLocal(d.id, to)} />
          </Field>
          <Field label="Colour">
            <ColorField value={d.color} onChange={(color) => color && op({ op: 'set-type', id: d.id, color })} />
          </Field>
          <Field label="Used by">{plural(d.uses, 'node')}</Field>
          <HoldsField value={d.holds} onChange={(holds) => op({ op: 'set-type', id: d.id, holds })} />
          {view.things && <ShuffleTypeField value={d.shuffle} onChange={(shuffle) => op({ op: 'set-type', id: d.id, shuffle })} />}
          {view.things && <AllowBlock allow={d.allow} block={d.block} onChange={(p) => op({ op: 'set-type', id: d.id, ...p })} />}
          <Actions>
            <RulesAct id={d.id} />
            <Act danger onClick={() => dispatch({ type: 'delete-type', id: d.id })}>
              <Trash2 className="size-3.5" /> Delete
            </Act>
          </Actions>
        </>
      );

    case 'channel-type':
      return (
        <>
          <h3 className="text-lg">Channel type</h3>
          <Field label="Name">
            <TextField label="Type name" value={d.name} onCommit={(name) => op({ op: 'set-type', id: d.id, name })} />
          </Field>
          <Field label="ID">
            <IdField id={d.id} onRename={rename(d.id)} problem={(to) => idProblemLocal(d.id, to)} />
          </Field>
          <Field label="Colour">
            <ColorField value={d.color} onChange={(color) => color && op({ op: 'set-type', id: d.id, color })} />
          </Field>
          <Field label="Direction">
            <Segmented
              size="sm"
              value={d.direction}
              onChange={(direction) => op({ op: 'set-type', id: d.id, direction })}
              options={[
                { value: 'two_way', label: 'Both ways' },
                { value: 'one_way', label: 'One way' },
              ]}
            />
          </Field>
          <Field label="Angle" hint="For movement rules: orthogonal or diagonal steps.">
            <Segmented
              size="sm"
              value={d.angle}
              onChange={(angle) => op({ op: 'set-type', id: d.id, angle })}
              options={[
                { value: 'any', label: 'Any' },
                { value: 'orthogonal', label: 'Orthogonal' },
                { value: 'diagonal', label: 'Diagonal' },
              ]}
            />
          </Field>
          <Field label="Used by">{plural(d.uses, 'channel')}</Field>
          {view.things && <AllowBlock allow={d.allow} block={d.block} onChange={(p) => op({ op: 'set-type', id: d.id, ...p })} />}
          <Actions>
            <RulesAct id={d.id} />
            <Act onClick={() => dispatch({ type: 'library-add', id: d.id })} title="Saves it as a path preset that every project can take in">
              <Library className="size-3.5" /> Copy to the library
            </Act>
            <Act danger onClick={() => dispatch({ type: 'delete-type', id: d.id })}>
              <Trash2 className="size-3.5" /> Delete
            </Act>
          </Actions>
        </>
      );

    case 'layout':
      return (
        <>
          <h3 className="text-lg">Saved layout</h3>
          <Field label="Name">
            <TextField label="Layout name" value={d.name} onCommit={(name) => op({ op: 'set-layout', id: d.id, name })} />
          </Field>
          <Field label="ID">
            <IdField id={d.id} onRename={rename(d.id)} problem={(to) => idProblemLocal(d.id, to)} />
          </Field>
          <Field label="Holds">
            {plural(d.cells, 'cell')}, {plural(d.nodes, 'node')}, {plural(d.channels, 'channel')}
          </Field>
          <Actions>
            <Act onClick={() => dispatch({ type: 'place-layout', layout: d.id })} title="Then click in a zone; [ and ] turn it">
              <Waypoints className="size-3.5" /> Place on the board
            </Act>
            <Act onClick={() => dispatch({ type: 'library-add', id: d.id })} title="Every project can take it in from the library">
              <Library className="size-3.5" /> Copy to the library
            </Act>
            <Act danger onClick={() => op({ op: 'delete-layout', id: d.id })}>
              <Trash2 className="size-3.5" /> Delete
            </Act>
          </Actions>
        </>
      );

    case 'library-layout':
      return (
        <>
          <h3 className="text-lg">Library layout</h3>
          <Field label="Name">{d.name}</Field>
          <Field label="ID">
            <Mono>{d.id}</Mono>
          </Field>
          <Field label="Holds">
            {plural(d.cells, 'cell')}, {plural(d.nodes, 'node')}, {plural(d.channels, 'channel')}
          </Field>
          {d.types.length > 0 && <Field label="Brings the types">{d.types.join(', ')}</Field>}
          <Field label="File">
            <Path>{`library/${d.file}`}</Path>
          </Field>
          <Actions>
            <Act onClick={() => dispatch({ type: 'library-take', file: d.file })}>
              <Plus className="size-3.5" /> Copy into this project
            </Act>
            <Act danger onClick={() => dispatch({ type: 'library-remove', file: d.file })}>
              <Trash2 className="size-3.5" /> Remove from the library
            </Act>
          </Actions>
        </>
      );

    case 'library-channel-type':
      return (
        <>
          <h3 className="text-lg">Path preset</h3>
          <Field label="Name">
            <span className="flex items-center gap-2">
              <span className="size-3 rounded-sm border border-line" style={{ background: d.color }} /> {d.name}
            </span>
          </Field>
          <Field label="ID">
            <Mono>{d.id}</Mono>
          </Field>
          <Field label="Direction and angle">
            {d.direction === 'one_way' ? 'One way' : 'Both ways'}, {d.angle === 'any' ? 'any angle' : d.angle}
          </Field>
          <Field label="File">
            <Path>{`library/${d.file}`}</Path>
          </Field>
          <Actions>
            <Act onClick={() => dispatch({ type: 'library-take', file: d.file })}>
              <Plus className="size-3.5" /> Copy into this project
            </Act>
            <Act danger onClick={() => dispatch({ type: 'library-remove', file: d.file })}>
              <Trash2 className="size-3.5" /> Remove from the library
            </Act>
          </Actions>
        </>
      );

    case 'missing':
      return <p className="text-sm text-muted">That is no longer in the project.</p>;
  }
}

/** The properties panel (SPEC: Editors and tooling): the selection's properties. */
export function Properties() {
  const { view, dispatch } = usePanel();
  if (!view.open) return <p className="p-3 text-sm text-muted">No project is open.</p>;
  const sel = view.selection;
  let body: ReactNode;

  if (view.play) body = <PlayDetail play={view.play} />;
  else if (!sel) body = <p className="text-sm text-muted">Select something on the board or in the project tree to see its properties here.</p>;
  else if (view.detail) body = <BoardDetail view={view} />;
  else if (sel.kind === 'thing' && view.things) body = <ThingDetail id={sel.id} />;
  else if (sel.kind === 'elements' && view.things) body = <ElementsDetail template={sel.template} face={sel.face} ids={sel.ids} />;
  else if (sel.kind === 'players' && view.things) body = <PlayersDetail />;
  else if (sel.kind === 'stage' && view.time) body = <StageDetail id={sel.id} />;
  else if (sel.kind === 'game_end' && view.time) body = <GameEndDetail id={sel.id} />;
  else if (sel.kind === 'rules' && view.rules) body = <RulesDetail path={sel.path} />;
  else if (sel.kind === 'project')
    body = (
      <>
        <h3 className="text-lg">Project</h3>
        <Field label="Game name">
          <TextField label="Game name" value={view.name} onCommit={(name) => name.trim() && dispatch({ type: 'rename-project', name })} />
        </Field>
        <Field label="Measure in" hint="Lengths are kept in millimetres; this sets how they are shown and typed.">
          <Segmented<Unit> size="sm" value={view.unit} onChange={(unit) => dispatch({ type: 'set-unit', unit })} options={[{ value: 'cm', label: UNIT_LABEL.cm }, { value: 'in', label: UNIT_LABEL.in }]} />
        </Field>
        <Field label="Snapping step" hint="The grid that drawing and moving snap to. Hold Option to draw without snapping.">
          <LengthField label="Snapping step" mm={view.snap} unit={view.unit} onCommit={(snap) => snap > 0 && dispatch({ type: 'set-snap', snap })} />
        </Field>
        <Field label="Folder">
          <Path>{view.root}</Path>
        </Field>
        <Field label="Format">Version {view.version}</Field>
        <Field label="State">{view.dirty ? <span className="text-accent">Unsaved changes (Cmd+S saves)</span> : 'Saved'}</Field>
      </>
    );
  else if (sel.kind === 'folder') {
    const f = view.folders.find((x) => x.key === sel.key)!;
    body = (
      <>
        <h3 className="text-lg">{f.label}</h3>
        <Field label="Holds">{f.holds}</Field>
        <Field label="Folder">
          <Path>{`${view.root}/${f.folder}`}</Path>
        </Field>
        <Field label="Files">{f.files.length === 0 ? `None yet. Stage ${f.stage} starts filling it.` : f.files.length}</Field>
      </>
    );
  } else if (sel.kind === 'file') {
    const file = [...view.folders.flatMap((f) => f.files), ...view.others].find((x) => x.path === sel.path);
    const broken = view.board?.broken.find((x) => x.path === sel.path);
    body = file ? (
      <>
        <h3 className="break-all text-lg">{file.path.split('/').pop()}</h3>
        <Field label="Path">
          <Path>{`${view.root}/${file.path}`}</Path>
        </Field>
        <Field label="Size">{formatBytes(file.size)}</Field>
        {broken && (
          <Field label="Could not be read">
            <span className="text-accent">{broken.problem}</span>
            <p className="mt-1 text-[0.8125rem] text-muted">The file is kept exactly as it is. Fix it in a text editor and open the project again.</p>
          </Field>
        )}
      </>
    ) : (
      <p className="text-sm text-muted">That file is no longer in the project.</p>
    );
  } else body = <p className="text-sm text-muted">That is no longer in the project.</p>;

  // A new selection starts at the top of the panel.
  return (
    <div key={view.play ? `play:${view.play.id}:${inspectKey(view.play)}` : selectionKey(sel)} className="h-full space-y-4 overflow-y-auto p-3 scrollbar-thin">
      {body}
    </div>
  );
}

/** A rules file: its name (the game's own files), what it is written on, and its problems. */
function RulesDetail({ path }: { path: string }) {
  const { view, dispatch } = usePanel();
  const f = view.rules!.files.find((x) => x.path === path);
  if (!f) return <p className="text-sm text-muted">That is no longer in the project.</p>;
  return (
    <>
      <h3 className="text-lg">Rules</h3>
      {f.owner ? (
        <Field label="Written on" hint="Its rules apply to it; self is it. The file is named by its ID and moves when that is renamed.">
          {f.name}
        </Field>
      ) : (
        <Field label="Name" hint="The game’s own rules. Files run in the order of their names.">
          <TextField label="Rules file name" value={f.name} onCommit={(name) => name.trim() && dispatch({ type: 'edit', op: { op: 'rename-rules', path, name } })} />
        </Field>
      )}
      <Field label="File">
        <Path>{`${view.root}/${f.path}`}</Path>
      </Field>
      <Field label="Problems">
        {f.errors + f.warnings === 0 ? (
          'None'
        ) : (
          <span className={f.errors ? 'text-danger' : 'text-warn'}>
            {[f.errors && `${f.errors} ${f.errors === 1 ? 'error' : 'errors'}`, f.warnings && `${f.warnings} ${f.warnings === 1 ? 'warning' : 'warnings'}`].filter(Boolean).join(', ')}
          </span>
        )}
      </Field>
      <Actions>
        <Act onClick={() => dispatch({ type: 'open-rules', path })}>
          <FileCode2 className="size-3.5" /> Open in the Rules tab
        </Act>
        <Act danger onClick={() => dispatch({ type: 'edit', op: { op: 'delete-rules', path } })} title="Cmd+Z brings it back">
          <Trash2 className="size-3.5" /> Delete
        </Act>
      </Actions>
    </>
  );
}

function inspectKey(play: NonNullable<PanelView['play']>): string {
  const i = play.inspect;
  if (!i) return '';
  return i.kind === 'place' ? `place:${i.place}` : `thing:${i.place}:${i.index}:${i.label}`;
}

function selectionKey(sel: PanelView['selection']): string {
  if (!sel) return '';
  if (sel.kind === 'board') return `board:${sel.ids.join()}`;
  if (sel.kind === 'elements') return `elements:${sel.template}:${sel.face}`;
  if (sel.kind === 'folder') return `folder:${sel.key}`;
  if (sel.kind === 'file') return `file:${sel.path}`;
  if (sel.kind === 'library') return `library:${sel.file}`;
  if (sel.kind === 'rules') return `rules:${sel.path}`;
  if ('id' in sel) return `${sel.kind}:${sel.id}`;
  return sel.kind;
}
