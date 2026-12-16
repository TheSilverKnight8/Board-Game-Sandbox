import { useEffect, useState, type ReactNode } from 'react';
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowUp, BringToFront, Copy, PenTool, Plus, SendToBack, Table, Trash2, X } from 'lucide-react';
import { formatBytes } from '../lib/actions';
import type { BoardOp } from '../lib/board/ops';
import type { Unit } from '../lib/board/units';
import {
  CARD_SIZES,
  FIELD_TYPES,
  HOLDINGS,
  MAX_SEATS,
  RESOURCE_ICONS,
  SEAT_FILL,
  VISIBILITIES,
  type Element,
  type Fill,
  type Holding,
  type Limit,
  type Players,
  type Rules,
  type Shape,
  type StartThing,
  type Template,
  type Visibility,
} from '../lib/things/model';
import type { ElementPatch } from '../lib/things/ops';
import type { PanelView } from '../lib/store';
import { Check, ColorField, CountField, Field, IdField, LengthField, TextField } from '../components/fields';
import { RESOURCE_ICON } from '../components/thingIcons';
import { cx, Segmented, Select } from '../components/ui';
import { usePanel } from './context';
import { FaceCanvas } from './FaceCanvas';
import { Act, Actions, idProblemLocal, Mono, Path, Ref, RulesAct } from './parts';
import { VISIBILITY_LABEL } from './DataTable';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const selectClass = 'h-9 rounded-lg py-0 text-[0.875rem]';

const SHAPES: { value: Shape; label: string }[] = [
  { value: 'rect', label: 'Rectangle' },
  { value: 'ellipse', label: 'Ellipse' },
  { value: 'hex', label: 'Hexagon' },
];

export const HOLDING_LABEL: Record<Holding, { label: string; hint: string }> = {
  stack: { label: 'Stack', hint: 'One on another; the top one shows (a deck, a pile).' },
  bag: { label: 'Bag', hint: 'Hidden and unordered; drawn at random.' },
  hand: { label: 'Hand', hint: 'Fanned out, seen by their owner.' },
  spread: { label: 'Spread', hint: 'Side by side, all showing (a market row).' },
};

/** A number typed in a text field; empty is allowed when `allowEmpty`. */
function NumberField({ value, onCommit, label, allowEmpty, placeholder, className }: { value: number | null; onCommit: (v: number | null) => void; label: string; allowEmpty?: boolean; placeholder?: string; className?: string }) {
  const shown = value === null ? '' : String(value);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const bad = text.trim() === '' ? !allowEmpty : !Number.isFinite(Number(text));
  return (
    <input
      aria-label={label}
      value={text}
      inputMode="decimal"
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text === shown) return;
        if (bad) return setText(shown);
        onCommit(text.trim() === '' ? null : Number(text));
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setText(shown);
          e.stopPropagation();
        }
      }}
      className={cx('h-8 w-full rounded-lg border border-line bg-raised px-2 font-mono text-[0.8125rem] outline-none focus:border-navy focus:bg-surface', bad && 'border-accent', className)}
    />
  );
}

/** A face's or a shape's fill: the template's colour (or none), the owning seat's colour, or a colour. */
function FillField({ value, onChange, noneLabel }: { value: Fill; onChange: (f: Fill) => void; noneLabel: string }) {
  return (
    <div className="space-y-1.5">
      <Segmented
        size="xs"
        value={value === null ? 'none' : value === SEAT_FILL ? 'seat' : 'colour'}
        onChange={(v) => onChange(v === 'none' ? null : v === 'seat' ? SEAT_FILL : '#faeeda')}
        options={[
          { value: 'none', label: noneLabel },
          { value: 'seat', label: 'Seat colour', title: 'The colour of the seat that owns it' },
          { value: 'colour', label: 'A colour' },
        ]}
      />
      {value !== null && value !== SEAT_FILL && <ColorField value={value} onChange={(c) => c && onChange(c)} />}
    </div>
  );
}

function SmallButton({ label, onClick, children, disabled }: { label: string; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="flex size-6 shrink-0 items-center justify-center rounded text-muted hover:bg-raised hover:text-ink disabled:opacity-30">
      {children}
    </button>
  );
}

function Thing({ id }: { id: string }) {
  const { dispatch } = usePanel();
  return (
    <button type="button" className="font-mono text-[0.8125rem] text-navy underline decoration-line underline-offset-2 hover:decoration-accent" onClick={() => dispatch({ type: 'select', selection: { kind: 'thing', id } })}>
      {id}
    </button>
  );
}

// ---------------------------------------------------------------------------------
// Kinds, templates, components, resources and assets

export function ThingDetail({ id }: { id: string }) {
  const { view } = usePanel();
  const t = view.things!;
  const template = t.templates.find((x) => x.id === id);
  if (template) return <TemplateDetail template={template} />;
  for (const tt of t.templates) {
    const c = tt.components.find((x) => x.id === id);
    if (c) return <ComponentDetail template={tt} id={c.id} />;
  }
  const kind = t.kinds.find((x) => x.id === id);
  if (kind) return <KindDetail id={id} />;
  if (t.resources.some((x) => x.id === id)) return <ResourceDetail id={id} />;
  if (t.assets.some((x) => x.id === id)) return <AssetDetail id={id} />;
  return <p className="text-sm text-muted">That is no longer in the project.</p>;
}

function TemplateDetail({ template: t }: { template: Template }) {
  const { view, dispatch } = usePanel();
  const things = view.things!;
  const unit = view.unit;
  const op = (o: BoardOp) => dispatch({ type: 'edit', op: o });
  const kind = things.kinds.find((k) => k.id === t.kind);
  const preset = CARD_SIZES.find((s) => s.w === t.size.w && s.h === t.size.h);
  const [newField, setNewField] = useState('');
  const copies = t.components.reduce((n, c) => n + c.copies, 0);
  return (
    <>
      <h3 className="text-lg">Template</h3>
      <Field label="Name">
        <TextField label="Template name" value={t.name} onCommit={(name) => op({ op: 'set-template', id: t.id, name })} />
      </Field>
      <Field label="ID">
        <IdField id={t.id} onRename={(to) => op({ op: 'rename', from: t.id, to })} problem={(to) => idProblemLocal(t.id, to)} />
      </Field>
      <Field label="Kind" hint="Its components’ IDs start with the kind, so changing it renames them.">
        <Select aria-label="Kind" value={t.kind} onChange={(e) => op({ op: 'set-template', id: t.id, kind: e.target.value })} className={selectClass}>
          {things.kinds.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Size" hint="Its physical size, as printed.">
        {t.kind === 'kind.card' && (
          <Select
            aria-label="Card size"
            value={preset ? preset.name : ''}
            onChange={(e) => {
              const p = CARD_SIZES.find((s) => s.name === e.target.value);
              if (p) op({ op: 'set-template', id: t.id, size: { w: p.w, h: p.h } });
            }}
            className={cx(selectClass, 'mb-2')}
          >
            <option value="" disabled={!!preset}>
              Custom size
            </option>
            {CARD_SIZES.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name} ({s.w} × {s.h} mm)
              </option>
            ))}
          </Select>
        )}
        <div className="grid grid-cols-2 gap-2">
          <LengthField label="Width" mm={t.size.w} unit={unit} min={1} onCommit={(w) => op({ op: 'set-template', id: t.id, size: { ...t.size, w } })} />
          <LengthField label="Height" mm={t.size.h} unit={unit} min={1} onCommit={(h) => op({ op: 'set-template', id: t.id, size: { ...t.size, h } })} />
        </div>
      </Field>
      <Field label="Shape">
        <Segmented size="sm" value={t.shape} onChange={(shape) => op({ op: 'set-template', id: t.id, shape })} options={SHAPES} />
      </Field>
      {t.shape === 'rect' && (
        <Field label="Corner radius">
          <LengthField label="Corner radius" mm={t.corner} unit={unit} onCommit={(corner) => op({ op: 'set-template', id: t.id, corner })} />
        </Field>
      )}
      <Field label="Colour" hint="Faces with no colour of their own take it; so does the placeholder of a face with nothing on it.">
        <ColorField value={t.color} onChange={(color) => color && op({ op: 'set-template', id: t.id, color })} />
      </Field>
      <Field label="Who sees its face" hint="Each component can differ, in the data table.">
        <Segmented<Visibility> size="sm" value={t.visibility} onChange={(visibility) => op({ op: 'set-template', id: t.id, visibility })} options={VISIBILITIES.map((v) => ({ value: v, label: VISIBILITY_LABEL[v] }))} />
      </Field>

      <Field label={`Faces (${t.faces.length})`} hint={t.faces.length > 1 ? 'The first is the one that shows when it lies face up.' : undefined}>
        <ul className="space-y-2">
          {t.faces.map((f, i) => (
            <li key={f.name} className="rounded-lg border border-line p-2">
              <div className="flex items-center gap-1">
                <TextField label="Face name" value={f.name} className="h-8" onCommit={(name) => name.trim() && op({ op: 'set-face', template: t.id, face: f.name, name: name.trim() })} />
                <SmallButton label="Move up" disabled={i === 0} onClick={() => op({ op: 'move-face', template: t.id, face: f.name, by: -1 })}>
                  <ArrowUp className="size-3.5" />
                </SmallButton>
                <SmallButton label="Move down" disabled={i === t.faces.length - 1} onClick={() => op({ op: 'move-face', template: t.id, face: f.name, by: 1 })}>
                  <ArrowDown className="size-3.5" />
                </SmallButton>
                <SmallButton label={`Delete the ${f.name} face`} disabled={t.faces.length === 1} onClick={() => op({ op: 'delete-face', template: t.id, face: f.name })}>
                  <Trash2 className="size-3.5" />
                </SmallButton>
              </div>
              <div className="mt-1.5">
                <FillField value={f.background} noneLabel="Template’s" onChange={(background) => op({ op: 'set-face', template: t.id, face: f.name, background })} />
              </div>
              <button type="button" className="mt-1.5 text-[0.75rem] text-navy underline decoration-line underline-offset-2" onClick={() => {
                dispatch({ type: 'open-template', id: t.id, panel: 'designer' });
                dispatch({ type: 'designer', face: f.name });
              }}>
                Edit in the component editor ({plural(f.elements.length, 'element')})
              </button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => op({ op: 'add-face', template: t.id })} className="mt-1.5 flex items-center gap-1 text-[0.8125rem] text-muted hover:text-ink">
          <Plus className="size-3.5" /> Add a face
        </button>
      </Field>

      <Field label={`Fields (${t.fields.length})`} hint="Columns of its data table. Text shows a field as {key}; an image can take its picture from an image field.">
        {t.fields.length > 0 && (
          <ul className="space-y-2">
            {t.fields.map((f, i) => (
              <li key={f.key} className="rounded-lg border border-line p-2">
                <div className="flex items-center gap-1">
                  <TextField label="Field name" value={f.name} className="h-8" onCommit={(name) => name.trim() && op({ op: 'set-field', template: t.id, key: f.key, name: name.trim() })} />
                  <SmallButton label="Move up" disabled={i === 0} onClick={() => op({ op: 'move-field', template: t.id, key: f.key, by: -1 })}>
                    <ArrowUp className="size-3.5" />
                  </SmallButton>
                  <SmallButton label="Move down" disabled={i === t.fields.length - 1} onClick={() => op({ op: 'move-field', template: t.id, key: f.key, by: 1 })}>
                    <ArrowDown className="size-3.5" />
                  </SmallButton>
                  <SmallButton label={`Delete the ${f.name} field`} onClick={() => op({ op: 'delete-field', template: t.id, key: f.key })}>
                    <Trash2 className="size-3.5" />
                  </SmallButton>
                </div>
                <div className="mt-1.5 grid grid-cols-[1fr_auto] items-center gap-1.5">
                  <TextField label="Field key" value={f.key} className="h-8 font-mono text-[0.75rem]" onCommit={(newKey) => newKey.trim() && newKey.trim() !== f.key && op({ op: 'set-field', template: t.id, key: f.key, newKey: newKey.trim() })} />
                  <select aria-label="Field type" value={f.type} onChange={(e) => op({ op: 'set-field', template: t.id, key: f.key, type: e.target.value as (typeof FIELD_TYPES)[number] })} className="h-8 rounded-lg border border-line bg-raised px-1.5 text-[0.8125rem]">
                    {FIELD_TYPES.map((x) => (
                      <option key={x} value={x}>
                        {x === 'text' ? 'Text' : x === 'number' ? 'Number' : 'Image'}
                      </option>
                    ))}
                  </select>
                </div>
                {t.faces.length > 1 && (
                  <select aria-label="Shown on" value={f.face ?? ''} onChange={(e) => op({ op: 'set-field', template: t.id, key: f.key, face: e.target.value || null })} className="mt-1.5 h-8 w-full rounded-lg border border-line bg-raised px-1.5 text-[0.8125rem]">
                    <option value="">Belongs to no one face</option>
                    {t.faces.map((x) => (
                      <option key={x.name} value={x.name}>
                        Belongs to the {x.name} face
                      </option>
                    ))}
                  </select>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-1.5 flex items-center gap-1.5">
          <input
            aria-label="New field name"
            placeholder="New field name"
            value={newField}
            onChange={(e) => setNewField(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newField.trim()) {
                op({ op: 'add-field', template: t.id, name: newField.trim() });
                setNewField('');
              }
            }}
            className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-raised px-2 text-[0.8125rem] outline-none focus:border-navy focus:bg-surface"
          />
          <Act
            onClick={() => {
              if (!newField.trim()) return;
              op({ op: 'add-field', template: t.id, name: newField.trim() });
              setNewField('');
            }}
          >
            <Plus className="size-3.5" /> Add
          </Act>
        </div>
      </Field>

      <Field label="Components">
        {plural(t.components.length, 'row')}, {plural(copies, 'copy').replace('copys', 'copies')} in the game
      </Field>
      <Actions>
        <Act onClick={() => dispatch({ type: 'open-template', id: t.id, panel: 'designer' })}>
          <PenTool className="size-3.5" /> Component editor
        </Act>
        <Act onClick={() => dispatch({ type: 'open-template', id: t.id, panel: 'table' })}>
          <Table className="size-3.5" /> Data table
        </Act>
        <RulesAct id={t.id} />
        <Act onClick={() => op({ op: 'duplicate-template', id: t.id })}>
          <Copy className="size-3.5" /> Duplicate
        </Act>
        <Act danger onClick={() => dispatch({ type: 'delete-thing', id: t.id })}>
          <Trash2 className="size-3.5" /> Delete
        </Act>
      </Actions>
      {kind && <p className="text-[0.75rem] text-muted">Saved as <Path>{`templates/${t.id.split('.')[1]}.json`}</Path> with its rows in <Path>{`tables/${t.id.split('.')[1]}.csv`}</Path>.</p>}
    </>
  );
}

function ComponentDetail({ template: t, id }: { template: Template; id: string }) {
  const { view, dispatch } = usePanel();
  const things = view.things!;
  const c = t.components.find((x) => x.id === id)!;
  const op = (o: BoardOp) => dispatch({ type: 'edit', op: o });
  const placed = things.placed[c.id];
  const images = things.assets.filter((a) => a.type === 'image');
  return (
    <>
      <h3 className="text-lg">Component</h3>
      <div className="flex flex-wrap items-end gap-2">
        {t.faces.map((f) => (
          <figure key={f.name} className="text-center">
            <FaceCanvas template={t} face={f} component={c} maxW={110} maxH={120} />
            <figcaption className="mt-0.5 text-[0.6875rem] text-muted">{f.name}</figcaption>
          </figure>
        ))}
      </div>
      <Field label="Name">
        <TextField label="Component name" value={c.name} onCommit={(name) => op({ op: 'set-component', id: c.id, name })} />
      </Field>
      <Field label="ID">
        <IdField id={c.id} onRename={(to) => op({ op: 'rename', from: c.id, to })} problem={(to) => idProblemLocal(c.id, to)} />
      </Field>
      <Field label="Template">
        <Thing id={t.id} />
      </Field>
      <Field label="Copies in the game">
        <CountField label="Copies" value={c.copies} min={0} max={9999} onCommit={(copies) => op({ op: 'set-component', id: c.id, copies })} />
      </Field>
      <Field label="Tags" hint="Words, separated by spaces. Types can allow or block things by tag.">
        <TextField label="Tags" value={c.tags.join(' ')} className="font-mono text-[0.8125rem]" onCommit={(tags) => op({ op: 'set-component', id: c.id, tags })} />
      </Field>
      <Field label="Who sees its face">
        <Select aria-label="Visibility" value={c.visibility ?? ''} onChange={(e) => op({ op: 'set-component', id: c.id, visibility: (e.target.value || null) as Visibility | null })} className={selectClass}>
          <option value="">As its template ({VISIBILITY_LABEL[t.visibility].toLowerCase()})</option>
          {VISIBILITIES.map((v) => (
            <option key={v} value={v}>
              {VISIBILITY_LABEL[v]}
            </option>
          ))}
        </Select>
      </Field>
      {t.fields.map((f) => (
        <Field key={f.key} label={f.name}>
          {f.type === 'image' ? (
            <Select aria-label={f.name} value={c.values[f.key] ?? ''} onChange={(e) => op({ op: 'set-component', id: c.id, values: { [f.key]: e.target.value } })} className={selectClass}>
              <option value="">None</option>
              {images.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.file.replace(/^assets\//, '')}
                </option>
              ))}
            </Select>
          ) : (
            <TextField label={f.name} value={c.values[f.key] ?? ''} className={f.type === 'number' ? 'font-mono text-[0.8125rem]' : undefined} onCommit={(v) => op({ op: 'set-component', id: c.id, values: { [f.key]: v } })} />
          )}
        </Field>
      ))}
      <Field label="At the start" hint="Drag it from the project tree onto a node, or add it in a node’s properties.">
        {placed ? (
          <span>
            {plural(placed.copies, 'copy').replace('copys', 'copies')} on{' '}
            {placed.nodes.map((n, i) => (
              <span key={n}>
                {i > 0 && ', '}
                <Ref id={n} />
              </span>
            ))}
          </span>
        ) : (
          <span className="text-muted">Not placed</span>
        )}
      </Field>
      <Actions>
        <Act
          onClick={() => {
            dispatch({ type: 'open-template', id: t.id, panel: 'designer' });
            dispatch({ type: 'designer', preview: c.id });
          }}
        >
          <PenTool className="size-3.5" /> Show in the editor
        </Act>
        <RulesAct id={c.id} />
        <Act onClick={() => op({ op: 'duplicate-components', ids: [c.id] })}>
          <Copy className="size-3.5" /> Duplicate
        </Act>
        <Act danger onClick={() => dispatch({ type: 'delete-thing', id: c.id })}>
          <Trash2 className="size-3.5" /> Delete
        </Act>
      </Actions>
    </>
  );
}

function KindDetail({ id }: { id: string }) {
  const { view, dispatch } = usePanel();
  const k = view.things!.kinds.find((x) => x.id === id)!;
  const op = (o: BoardOp) => dispatch({ type: 'edit', op: o });
  return (
    <>
      <h3 className="text-lg">Kind</h3>
      <Field label="Name">{k.builtin ? k.name : <TextField label="Kind name" value={k.name} onCommit={(name) => name.trim() && op({ op: 'set-kind', id: k.id, name })} />}</Field>
      <Field label="ID" hint={k.builtin ? 'Built in: every project has it.' : 'Its templates’ components’ IDs start with its name; renaming it renames them.'}>
        {k.builtin ? <Mono>{k.id}</Mono> : <IdField id={k.id} onRename={(to) => op({ op: 'rename', from: k.id, to })} problem={(to) => idProblemLocal(k.id, to)} />}
      </Field>
      <Field label="Templates">{k.templates}</Field>
      <Actions>
        <Act onClick={() => op({ op: 'add-template', kind: k.id })}>
          <Plus className="size-3.5" /> Add a {k.name.toLowerCase()} template
        </Act>
        {!k.builtin && (
          <Act danger onClick={() => dispatch({ type: 'delete-thing', id: k.id })}>
            <Trash2 className="size-3.5" /> Delete
          </Act>
        )}
      </Actions>
    </>
  );
}

function ResourceDetail({ id }: { id: string }) {
  const { view, dispatch } = usePanel();
  const things = view.things!;
  const r = things.resources.find((x) => x.id === id)!;
  const op = (o: BoardOp) => dispatch({ type: 'edit', op: o });
  const images = things.assets.filter((a) => a.type === 'image');
  return (
    <>
      <h3 className="text-lg">Resource</h3>
      <Field label="Name">
        <TextField label="Resource name" value={r.name} onCommit={(name) => name.trim() && op({ op: 'set-resource', id: r.id, name })} />
      </Field>
      <Field label="ID">
        <IdField id={r.id} onRename={(to) => op({ op: 'rename', from: r.id, to })} problem={(to) => idProblemLocal(r.id, to)} />
      </Field>
      <Field label="Colour">
        <ColorField value={r.color} onChange={(color) => color && op({ op: 'set-resource', id: r.id, color })} />
      </Field>
      <Field label="Icon">
        <div className="flex flex-wrap gap-1">
          <button type="button" onClick={() => op({ op: 'set-resource', id: r.id, icon: null })} className={cx('h-7 rounded-md border px-2 text-[0.6875rem]', r.icon === null ? 'border-accent text-ink' : 'border-line text-muted hover:text-ink')}>
            None
          </button>
          {RESOURCE_ICONS.map((name) => {
            const Icon = RESOURCE_ICON[name];
            return (
              <button key={name} type="button" aria-label={`Icon ${name}`} title={name} onClick={() => op({ op: 'set-resource', id: r.id, icon: name })} className={cx('flex size-7 items-center justify-center rounded-md border', r.icon === name ? 'border-accent ring-2 ring-accent/40' : 'border-line')}>
                <Icon className="size-4" style={{ color: r.color }} />
              </button>
            );
          })}
        </div>
        {images.length > 0 && (
          <Select aria-label="Icon from an image" value={images.some((a) => a.id === r.icon) ? r.icon! : ''} onChange={(e) => e.target.value && op({ op: 'set-resource', id: r.id, icon: e.target.value })} className={cx(selectClass, 'mt-2')}>
            <option value="">Or an image…</option>
            {images.map((a) => (
              <option key={a.id} value={a.id}>
                {a.file.replace(/^assets\//, '')}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Used by">{plural(r.uses, 'node')}</Field>
      <Actions>
        <Act danger onClick={() => dispatch({ type: 'delete-thing', id: r.id })}>
          <Trash2 className="size-3.5" /> Delete
        </Act>
      </Actions>
    </>
  );
}

/** An image, or a line of type in a font, drawn the way faces draw it (with the same loaded image or font). */
function AssetPreview({ id, type }: { id: string; type: string }) {
  const tpl: Template = {
    id: 'template.preview',
    name: '',
    kind: 'kind.tile',
    size: { w: 60, h: type === 'font' ? 16 : 45 },
    shape: 'rect',
    corner: 0,
    color: '#ffffff',
    visibility: 'everyone',
    fields: [],
    faces: [
      {
        name: 'preview',
        background: '#ffffff',
        elements:
          type === 'image'
            ? [{ id: 'e1', type: 'image', x: 0, y: 0, w: 60, h: 45, asset: id, field: null, fit: 'contain' }]
            : [{ id: 'e1', type: 'text', x: 1, y: 1, w: 58, h: 14, text: 'Aa Bb Cc 123', font: id, size: 18, color: '#002657', align: 'left', bold: false }],
      },
    ],
    components: [],
  };
  return <FaceCanvas template={tpl} component={null} maxW={240} maxH={180} className="rounded-lg border border-line" />;
}

function AssetDetail({ id }: { id: string }) {
  const { view, dispatch } = usePanel();
  const a = view.things!.assets.find((x) => x.id === id)!;
  return (
    <>
      <h3 className="break-all text-lg">{a.file.split('/').pop()}</h3>
      {a.type !== 'sound' && <AssetPreview id={a.id} type={a.type} />}
      <Field label="ID" hint="Templates and resources name it by its ID, so the file can be renamed in Finder; it is found again by its contents.">
        <IdField id={a.id} onRename={(to) => dispatch({ type: 'edit', op: { op: 'rename', from: a.id, to } })} problem={(to) => idProblemLocal(a.id, to)} />
      </Field>
      <Field label="Kind">{a.type === 'image' ? 'Image' : a.type === 'font' ? 'Font' : 'Sound (kept for later stages; nothing plays it yet)'}</Field>
      <Field label="File">
        <Path>{`${view.root}/${a.file}`}</Path>
      </Field>
      <Field label="Size">{formatBytes(a.size)}</Field>
      <Field label="Used by">{plural(a.uses, 'place')}</Field>
      <Actions>
        <Act danger onClick={() => dispatch({ type: 'delete-thing', id: a.id })}>
          <Trash2 className="size-3.5" /> Delete
        </Act>
      </Actions>
    </>
  );
}

// ---------------------------------------------------------------------------------
// Players

export function PlayersDetail() {
  const { view, dispatch } = usePanel();
  const p = view.things!.players;
  const set = (next: Players) => dispatch({ type: 'set-players', players: next });
  return (
    <>
      <h3 className="text-lg">Players</h3>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Fewest">
          <CountField label="Fewest players" value={p.min} min={1} max={MAX_SEATS} onCommit={(min) => set({ ...p, min, max: Math.max(min, p.max) })} />
        </Field>
        <Field label="Most">
          <CountField label="Most players" value={p.max} min={1} max={MAX_SEATS} onCommit={(max) => set({ ...p, max, min: Math.min(p.min, max) })} />
        </Field>
      </div>
      <Field label="Seats" hint="One for each player, up to the most. Per-seat zones get a copy for each seat, in its colour; pieces can take their owner’s colour.">
        <ul className="space-y-2">
          {p.seats.map((s, i) => (
            <li key={i} className="rounded-lg border border-line p-2">
              <div className="flex items-center gap-2">
                <span className="w-5 text-center font-mono text-[0.75rem] text-muted">{i + 1}</span>
                <TextField label={`Seat ${i + 1} name`} value={s.name} className="h-8" onCommit={(name) => name.trim() && set({ ...p, seats: p.seats.map((x, j) => (j === i ? { ...x, name: name.trim() } : x)) })} />
              </div>
              <div className="mt-1.5 pl-7">
                <ColorField value={s.color} onChange={(color) => color && set({ ...p, seats: p.seats.map((x, j) => (j === i ? { ...x, color } : x)) })} />
              </div>
            </li>
          ))}
        </ul>
      </Field>
      <p className="text-[0.75rem] text-muted">Kept in manifest.json. Undo does not cover it.</p>
    </>
  );
}

// ---------------------------------------------------------------------------------
// Elements of a face, selected in the component editor

export function ElementsDetail({ template: tid, face: fname, ids }: { template: string; face: string; ids: string[] }) {
  const { view, dispatch } = usePanel();
  const things = view.things!;
  const t = things.templates.find((x) => x.id === tid);
  const face = t?.faces.find((f) => f.name === fname);
  const els = face?.elements.filter((e) => ids.includes(e.id)) ?? [];
  if (!t || !face || els.length === 0) return <p className="text-sm text-muted">That is no longer in the project.</p>;
  const unit = view.unit;
  const set = (patch: ElementPatch) => dispatch({ type: 'edit', op: { op: 'set-elements', template: t.id, face: face.name, ids, patch } });
  const order = (to: 'front' | 'back' | 'forward' | 'backward') => dispatch({ type: 'edit', op: { op: 'order-elements', template: t.id, face: face.name, ids, to } });
  const e = els[0];
  const one = els.length === 1;
  const typeName = (x: Element) => (x.type === 'text' ? 'Text' : x.type === 'image' ? 'Image' : 'Shape');
  const same = els.every((x) => x.type === e.type);

  return (
    <>
      <h3 className="text-lg">{one ? typeName(e) : `${els.length} elements`}</h3>
      <Field label="On">
        <Thing id={t.id} /> <span className="text-muted">· {face.name} face</span>
      </Field>
      {one && (
        <>
          <Field label="Position (from the top-left corner)">
            <div className="grid grid-cols-2 gap-2">
              <LengthField label="Left" mm={e.x} unit={unit} min={-1e4} onCommit={(x) => set({ x })} />
              <LengthField label="Top" mm={e.y} unit={unit} min={-1e4} onCommit={(y) => set({ y })} />
            </div>
          </Field>
          <Field label="Size">
            <div className="grid grid-cols-2 gap-2">
              <LengthField label="Width" mm={e.w} unit={unit} min={0.5} onCommit={(w) => set({ w })} />
              <LengthField label="Height" mm={e.h} unit={unit} min={0.5} onCommit={(h) => set({ h })} />
            </div>
          </Field>
        </>
      )}
      {same && e.type === 'text' && <TextProps e={e} set={set} t={t} one={one} />}
      {same && e.type === 'image' && <ImageProps e={e} set={set} t={t} />}
      {same && e.type === 'shape' && <ShapeProps e={e} set={set} unit={unit} />}
      <Field label="Order">
        <div className="flex gap-1">
          <Act onClick={() => order('front')} title="In front of everything">
            <BringToFront className="size-3.5" /> Front
          </Act>
          <Act onClick={() => order('forward')}>
            <ArrowUp className="size-3.5" />
          </Act>
          <Act onClick={() => order('backward')}>
            <ArrowDown className="size-3.5" />
          </Act>
          <Act onClick={() => order('back')} title="Behind everything">
            <SendToBack className="size-3.5" /> Back
          </Act>
        </div>
      </Field>
      <Actions>
        <Act onClick={() => dispatch({ type: 'edit', op: { op: 'duplicate-elements', template: t.id, face: face.name, ids, dx: 2, dy: 2 } })} title="Cmd+D in the editor">
          <Copy className="size-3.5" /> Duplicate
        </Act>
        <Act danger onClick={() => dispatch({ type: 'edit', op: { op: 'delete-elements', template: t.id, face: face.name, ids } })}>
          <Trash2 className="size-3.5" /> Delete
        </Act>
      </Actions>
    </>
  );
}

function TextProps({ e, set, t, one }: { e: Extract<Element, { type: 'text' }>; set: (p: ElementPatch) => void; t: Template; one: boolean }) {
  const { view } = usePanel();
  const fonts = view.things!.assets.filter((a) => a.type === 'font');
  const keys = ['name', 'id', ...t.fields.filter((f) => f.type !== 'image').map((f) => f.key)];
  return (
    <>
      {one && (
        <Field label="Text" hint={<>Fill in data with {keys.map((k, i) => <span key={k}>{i > 0 && ', '}<code className="font-mono">{`{${k}}`}</code></span>)}.</>}>
          <TextField label="Text" value={e.text} onCommit={(text) => set({ text })} />
        </Field>
      )}
      <Field label="Font">
        <Select aria-label="Font" value={e.font ?? ''} onChange={(ev) => set({ font: ev.target.value || null })} className={selectClass}>
          <option value="">The app’s (Archivo)</option>
          {fonts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.file.replace(/^assets\//, '')}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Size (pt)">
          <NumberField label="Text size" value={e.size} onCommit={(v) => v !== null && v > 0 && set({ size: v })} />
        </Field>
        <Field label="Weight">
          <Check checked={e.bold} onChange={(bold) => set({ bold })}>
            Bold
          </Check>
        </Field>
      </div>
      <Field label="Align">
        <Segmented
          size="sm"
          value={e.align}
          onChange={(align) => set({ align })}
          options={[
            { value: 'left', label: <AlignLeft className="size-3.5" />, title: 'Left' },
            { value: 'center', label: <AlignCenter className="size-3.5" />, title: 'Centre' },
            { value: 'right', label: <AlignRight className="size-3.5" />, title: 'Right' },
          ]}
        />
      </Field>
      <Field label="Colour">
        <ColorField value={e.color} onChange={(color) => color && set({ color })} />
      </Field>
    </>
  );
}

function ImageProps({ e, set, t }: { e: Extract<Element, { type: 'image' }>; set: (p: ElementPatch) => void; t: Template }) {
  const { view, dispatch } = usePanel();
  const images = view.things!.assets.filter((a) => a.type === 'image');
  const fields = t.fields.filter((f) => f.type === 'image');
  return (
    <>
      <Field label="Picture" hint={fields.length ? 'From an image field, each component shows its own.' : 'Add an image field to the template for a picture per component.'}>
        <Select
          aria-label="Picture"
          value={e.field ? `field:${e.field}` : e.asset ? `asset:${e.asset}` : ''}
          onChange={(ev) => {
            const v = ev.target.value;
            if (v.startsWith('field:')) set({ field: v.slice(6), asset: null });
            else if (v.startsWith('asset:')) set({ asset: v.slice(6), field: null });
            else set({ asset: null, field: null });
          }}
          className={selectClass}
        >
          <option value="">None</option>
          {fields.length > 0 && (
            <optgroup label="From a field">
              {fields.map((f) => (
                <option key={f.key} value={`field:${f.key}`}>
                  {f.name}
                </option>
              ))}
            </optgroup>
          )}
          {images.length > 0 && (
            <optgroup label="The same on every component">
              {images.map((a) => (
                <option key={a.id} value={`asset:${a.id}`}>
                  {a.file.replace(/^assets\//, '')}
                </option>
              ))}
            </optgroup>
          )}
        </Select>
        {images.length === 0 && (
          <button type="button" className="mt-1 text-[0.75rem] text-navy underline decoration-line underline-offset-2" onClick={() => dispatch({ type: 'import-assets' })}>
            Import images…
          </button>
        )}
      </Field>
      <Field label="Fit">
        <Segmented
          size="sm"
          value={e.fit}
          onChange={(fit) => set({ fit })}
          options={[
            { value: 'contain', label: 'Whole picture', title: 'All of it shows, inside the box' },
            { value: 'cover', label: 'Fill the box', title: 'Fills the box; edges may be cut off' },
          ]}
        />
      </Field>
    </>
  );
}

function ShapeProps({ e, set, unit }: { e: Extract<Element, { type: 'shape' }>; set: (p: ElementPatch) => void; unit: Unit }) {
  return (
    <>
      <Field label="Shape">
        <Segmented size="sm" value={e.shape} onChange={(shape) => set({ shape })} options={SHAPES} />
      </Field>
      {e.shape === 'rect' && (
        <Field label="Corner radius">
          <LengthField label="Corner radius" mm={e.corner} unit={unit} onCommit={(corner) => set({ corner })} />
        </Field>
      )}
      <Field label="Fill">
        <FillField value={e.fill} noneLabel="None" onChange={(fill) => set({ fill })} />
      </Field>
      <Field label="Outline">
        <ColorField value={e.stroke} allowNone onChange={(stroke) => set({ stroke })} />
        {e.stroke && (
          <div className="mt-1.5">
            <LengthField label="Outline width" mm={e.strokeWidth} unit={unit} onCommit={(strokeWidth) => set({ strokeWidth })} />
          </div>
        )}
      </Field>
    </>
  );
}

// ---------------------------------------------------------------------------------
// Allow and block lists of node and channel types

export function RulesEditor({ value, onChange, label }: { value: Rules; onChange: (r: Rules) => void; label: string }) {
  const { view } = usePanel();
  const things = view.things!;
  const [tag, setTag] = useState('');
  const names = new Map<string, string>();
  for (const k of things.kinds) names.set(k.id, k.name);
  for (const t of things.templates) for (const c of t.components) names.set(c.id, c.name || c.id);
  const chips = [
    ...value.kinds.map((id) => ({ id, text: `Every ${(names.get(id) ?? id).toLowerCase()}`, drop: () => onChange({ ...value, kinds: value.kinds.filter((x) => x !== id) }) })),
    ...value.components.map((id) => ({ id, text: names.get(id) ?? id, drop: () => onChange({ ...value, components: value.components.filter((x) => x !== id) }) })),
    ...value.tags.map((id) => ({ id: `#${id}`, text: `Tagged ${id}`, drop: () => onChange({ ...value, tags: value.tags.filter((x) => x !== id) }) })),
  ];
  const addTag = () => {
    const t = tag.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
    if (t && !value.tags.includes(t)) onChange({ ...value, tags: [...value.tags, t] });
    setTag('');
  };
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1">
        {chips.length === 0 && <span className="text-[0.8125rem] text-muted">Nothing</span>}
        {chips.map((c) => (
          <span key={c.id} className="inline-flex items-center gap-1 rounded-full border border-line bg-raised py-0.5 pl-2 pr-1 text-[0.75rem]" title={c.id}>
            {c.text}
            <button type="button" aria-label={`Remove ${c.text}`} onClick={c.drop} className="rounded-full p-0.5 text-muted hover:text-ink">
              <X className="size-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-1.5">
        <Select
          aria-label={`${label}: add`}
          value=""
          onChange={(e) => {
            const v = e.target.value;
            if (v.startsWith('kind.') && !value.kinds.includes(v)) onChange({ ...value, kinds: [...value.kinds, v] });
            else if (v && !v.startsWith('kind.') && !value.components.includes(v)) onChange({ ...value, components: [...value.components, v] });
          }}
          className="h-8 rounded-lg py-0 text-[0.8125rem]"
          wrapperClassName="min-w-0 flex-1"
        >
          <option value="">Add…</option>
          <optgroup label="Kinds">
            {things.kinds.map((k) => (
              <option key={k.id} value={k.id}>
                Every {k.name.toLowerCase()}
              </option>
            ))}
          </optgroup>
          {things.templates
            .filter((t) => t.components.length)
            .map((t) => (
              <optgroup key={t.id} label={t.name}>
                {t.components.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name || c.id}
                  </option>
                ))}
              </optgroup>
            ))}
        </Select>
        <input
          aria-label={`${label}: tag`}
          placeholder="Tag"
          value={tag}
          onChange={(e) => setTag(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && addTag()}
          onBlur={() => tag.trim() && addTag()}
          className="h-8 w-24 rounded-lg border border-line bg-raised px-2 font-mono text-[0.75rem] outline-none focus:border-navy focus:bg-surface"
        />
      </div>
    </div>
  );
}

export function AllowBlock({ allow, block, onChange }: { allow: Rules; block: Rules; onChange: (p: { allow?: Rules; block?: Rules }) => void }) {
  return (
    <>
      <Field label="Allows" hint="When this lists anything, only what it lists may be here.">
        <RulesEditor label="Allows" value={allow} onChange={(a) => onChange({ allow: a })} />
      </Field>
      <Field label="Blocks" hint="What it lists may never be here, even when allowed.">
        <RulesEditor label="Blocks" value={block} onChange={(b) => onChange({ block: b })} />
      </Field>
    </>
  );
}

export function HoldsField({ value, onChange }: { value: Holding; onChange: (h: Holding) => void }) {
  return (
    <Field label="Holds things as" hint={HOLDING_LABEL[value].hint}>
      <Segmented<Holding> size="sm" value={value} onChange={onChange} options={HOLDINGS.map((h) => ({ value: h, label: HOLDING_LABEL[h].label, title: HOLDING_LABEL[h].hint }))} />
    </Field>
  );
}

// ---------------------------------------------------------------------------------
// A node's starting things and resources

export function NodeStart({ node, holds, perSeat, things: list, resources, limits }: { node: string; holds: Holding; perSeat: boolean; things: StartThing[]; resources: Record<string, number>; limits: Record<string, Limit> }) {
  const { view, dispatch } = usePanel();
  const things = view.things!;
  const op = (o: BoardOp) => dispatch({ type: 'edit', op: o });
  const setThings = (next: StartThing[]) => op({ op: 'set-start', node, things: next });
  const comp = new Map<string, { t: Template; name: string }>();
  for (const t of things.templates) for (const c of t.components) comp.set(c.id, { t, name: c.name || c.id });
  const resIds = [...new Set([...Object.keys(resources), ...Object.keys(limits)])];
  const unused = things.resources.filter((r) => !resIds.includes(r.id));
  const seats = things.players.seats;

  return (
    <>
      <Field label={`Starts with (${HOLDING_LABEL[holds].label.toLowerCase()})`} hint={list.length > 1 && holds === 'stack' ? 'The first is the top of the stack.' : perSeat ? 'Each seat’s copy of this zone starts with the same, owned by that seat.' : undefined}>
        {list.length === 0 && <span className="text-[0.8125rem] text-muted">Nothing. Drag a component here from the project tree, or add one.</span>}
        <ul className="space-y-1.5">
          {list.map((x, i) => {
            const t = 'component' in x ? comp.get(x.component)?.t : things.templates.find((tt) => tt.id === x.template);
            const name = 'component' in x ? (comp.get(x.component)?.name ?? x.component) : `Every ${t?.name ?? x.template}`;
            const patch = (p: Partial<StartThing>) => setThings(list.map((y, j) => (j === i ? ({ ...y, ...p } as StartThing) : y)));
            return (
              <li key={i} className="rounded-lg border border-line p-1.5">
                <div className="flex items-center gap-1">
                  <span className="min-w-0 flex-1 truncate text-[0.8125rem]" title={'component' in x ? x.component : x.template}>
                    {name}
                  </span>
                  {'component' in x && <CountField label={`Copies of ${name}`} value={x.copies} min={1} max={9999} className="h-7 w-14" onCommit={(copies) => patch({ copies } as Partial<StartThing>)} />}
                  <SmallButton label="Move up" disabled={i === 0} onClick={() => setThings(list.map((y, j) => (j === i - 1 ? list[i] : j === i ? list[i - 1] : y)))}>
                    <ArrowUp className="size-3.5" />
                  </SmallButton>
                  <SmallButton label="Remove" onClick={() => setThings(list.filter((_, j) => j !== i))}>
                    <X className="size-3.5" />
                  </SmallButton>
                </div>
                <div className="mt-1 flex gap-1.5">
                  {t && t.faces.length > 1 && (
                    <select aria-label="Showing" value={x.face ?? ''} onChange={(e) => patch({ face: e.target.value || null })} className="h-7 min-w-0 flex-1 rounded-md border border-line bg-raised px-1 text-[0.75rem]">
                      <option value="">{t.faces[0].name} up (as usual)</option>
                      {t.faces.slice(1).map((f) => (
                        <option key={f.name} value={f.name}>
                          {f.name} up
                        </option>
                      ))}
                    </select>
                  )}
                  {!perSeat && (
                    <select aria-label="Owner" value={x.owner ?? ''} onChange={(e) => patch({ owner: e.target.value ? Number(e.target.value) : null })} className="h-7 min-w-0 flex-1 rounded-md border border-line bg-raised px-1 text-[0.75rem]">
                      <option value="">No owner</option>
                      {seats.map((s, si) => (
                        <option key={si} value={si + 1}>
                          {s.name}’s
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <Select
          aria-label="Add a starting thing"
          value=""
          onChange={(e) => {
            const v = e.target.value;
            if (v.startsWith('every:')) op({ op: 'add-start', node, thing: { template: v.slice(6), face: null, owner: null } });
            else if (v) op({ op: 'add-start', node, thing: { component: v, copies: 1, face: null, owner: null } });
          }}
          className="h-8 rounded-lg py-0 text-[0.8125rem]"
          wrapperClassName="mt-1.5"
        >
          <option value="">Add…</option>
          {things.templates.map((t) => (
            <optgroup key={t.id} label={t.name}>
              <option value={`every:${t.id}`}>Every {t.name} (each row, as many as its copies)</option>
              {t.components.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name || c.id}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </Field>

      <Field label="Resources" hint="Its starting counts, with optional lowest and highest counts.">
        {resIds.length > 0 && (
          <table className="w-full text-[0.8125rem]">
            <thead>
              <tr className="text-left text-[0.6875rem] text-muted">
                <th className="font-normal">Resource</th>
                <th className="w-16 font-normal">Starts</th>
                <th className="w-14 font-normal">Lowest</th>
                <th className="w-14 font-normal">Highest</th>
                <th className="w-6" />
              </tr>
            </thead>
            <tbody>
              {resIds.map((rid) => {
                const r = things.resources.find((x) => x.id === rid);
                const lim = limits[rid] ?? { min: null, max: null };
                const setLimit = (next: Limit) => op({ op: 'set-limit', node, resource: rid, limit: next.min === null && next.max === null ? null : next });
                return (
                  <tr key={rid}>
                    <td className="truncate pr-1" title={rid}>
                      <span className="mr-1 inline-block size-2.5 rounded-full align-middle" style={{ background: r?.color ?? '#8a8f98' }} />
                      {r?.name ?? rid}
                    </td>
                    <td className="py-0.5 pr-1">
                      <NumberField label={`Starting ${r?.name ?? rid}`} value={resources[rid] ?? 0} onCommit={(v) => v !== null && op({ op: 'set-start', node, resources: { ...resources, [rid]: v } })} />
                    </td>
                    <td className="py-0.5 pr-1">
                      <NumberField label={`Lowest ${r?.name ?? rid}`} value={lim.min} allowEmpty placeholder="–" onCommit={(min) => setLimit({ ...lim, min })} />
                    </td>
                    <td className="py-0.5 pr-1">
                      <NumberField label={`Highest ${r?.name ?? rid}`} value={lim.max} allowEmpty placeholder="–" onCommit={(max) => setLimit({ ...lim, max })} />
                    </td>
                    <td>
                      <SmallButton
                        label={`Remove ${r?.name ?? rid}`}
                        onClick={() => {
                          const next = { ...resources };
                          delete next[rid];
                          op({ op: 'set-start', node, resources: next });
                          if (limits[rid]) op({ op: 'set-limit', node, resource: rid, limit: null });
                        }}
                      >
                        <X className="size-3.5" />
                      </SmallButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {things.resources.length === 0 ? (
          <span className="text-[0.8125rem] text-muted">The project has no resources yet. Add them in the project tree.</span>
        ) : (
          unused.length > 0 && (
            <Select aria-label="Add a resource" value="" onChange={(e) => e.target.value && op({ op: 'set-start', node, resources: { ...resources, [e.target.value]: 0 } })} className="h-8 rounded-lg py-0 text-[0.8125rem]" wrapperClassName="mt-1.5">
              <option value="">Add…</option>
              {unused.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          )
        )}
      </Field>
    </>
  );
}

// ---------------------------------------------------------------------------------
// Zones

/** What a zone shows as its board or mat: nothing, an image, or a component at its real size. */
export function ZoneArtField({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const { view } = usePanel();
  const things = view.things!;
  const images = things.assets.filter((a) => a.type === 'image');
  const known = !value || images.some((a) => a.id === value) || things.templates.some((t) => t.components.some((c) => c.id === value));
  return (
    <Field label="Art" hint="An image is fitted inside the zone; a component (a board or a mat) shows at its real size, in the middle.">
      <Select aria-label="Zone art" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className={selectClass}>
        <option value="">None</option>
        {!known && <option value={value!}>{value} (missing)</option>}
        {images.length > 0 && (
          <optgroup label="Images">
            {images.map((a) => (
              <option key={a.id} value={a.id}>
                {a.file.replace(/^assets\//, '')}
              </option>
            ))}
          </optgroup>
        )}
        {things.templates
          .filter((t) => t.components.length)
          .map((t) => (
            <optgroup key={t.id} label={t.name}>
              {t.components.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name || c.id}
                </option>
              ))}
            </optgroup>
          ))}
      </Select>
    </Field>
  );
}

export function SeatCopyDetail({ view: v }: { view: PanelView }) {
  const { dispatch } = usePanel();
  const d = v.detail as Extract<NonNullable<PanelView['detail']>, { kind: 'seat-copy' }>;
  const seat = v.things?.players.seats[d.seat - 1];
  const op = (o: BoardOp) => dispatch({ type: 'edit', op: o });
  return (
    <>
      <h3 className="text-lg">{seat?.name ?? `Seat ${d.seat}`}’s copy</h3>
      <Field label="Of the zone">
        <Ref id={d.zone} label={d.zoneName} />
      </Field>
      <Field label="Seat">
        <span className="flex items-center gap-2">
          <span className="size-3 rounded-sm border border-line" style={{ background: seat?.color }} /> {seat?.name ?? d.seat}
        </span>
      </Field>
      <Field label="Position (top-left corner)" hint="Only where it sits on the table: what it holds is the zone’s own, drawn once.">
        <div className="grid grid-cols-2 gap-2">
          <LengthField label="Copy left" mm={d.x} unit={v.unit} min={-1e7} onCommit={(x) => op({ op: 'move', ids: [d.id], dx: x - d.x, dy: 0 })} />
          <LengthField label="Copy top" mm={d.y} unit={v.unit} min={-1e7} onCommit={(y) => op({ op: 'move', ids: [d.id], dx: 0, dy: y - d.y })} />
        </div>
      </Field>
      <Field label="Turned">{d.degrees}°</Field>
      <Actions>
        <Act onClick={() => op({ op: 'rotate', ids: [d.id], degrees: -90 })} title="[">
          Turn left
        </Act>
        <Act onClick={() => op({ op: 'rotate', ids: [d.id], degrees: 90 })} title="]">
          Turn right
        </Act>
      </Actions>
    </>
  );
}

export function PerSeatField({ value, onChange, seats }: { value: boolean; onChange: (v: boolean) => void; seats: number }) {
  return (
    <Field label="Per seat" hint={value ? `Drawn once; each of the ${seats} seats gets a copy, which can be moved and turned. What a copy holds belongs to its seat.` : 'For a player area: draw it once and give each seat a copy.'}>
      <Check checked={value} onChange={onChange}>
        A copy for each seat
      </Check>
    </Field>
  );
}
