import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Copy, FileUp, Plus, Trash2 } from 'lucide-react';
import { VISIBILITIES, type Component, type Field, type Template, type Visibility } from '../lib/things/model';
import type { ThingOp } from '../lib/things/ops';
import { cx, Select } from '../components/ui';
import { usePanel } from './context';
import { FaceCanvas } from './FaceCanvas';

export const VISIBILITY_LABEL: Record<Visibility, string> = { everyone: 'Everyone', owner: 'Owner only', no_one: 'No one' };

/**
 * A template's data table (SPEC: data tables with CSV import; a deck of 60 cards is one
 * template plus 60 rows). Each row is a component: its ID, name, how many copies the game
 * has, its tags, who may see it, then one column per field. Cells keep a change on Return
 * or when they lose focus.
 */
export function DataTable() {
  const { view, dispatch } = usePanel();
  const things = view.things;
  if (!view.open || !things) return <p className="p-3 text-sm text-muted">No project is open.</p>;
  if (things.templates.length === 0) return <p className="p-3 text-sm text-muted">No templates yet. Add one from the project tree; its components are listed here, a row each.</p>;
  const template = things.templates.find((t) => t.id === view.designer.template) ?? things.templates[0];
  return <TableFor key={template.id} template={template} dispatchTemplate={(id) => dispatch({ type: 'designer', template: id })} />;
}

function TableFor({ template, dispatchTemplate }: { template: Template; dispatchTemplate: (id: string) => void }) {
  const { view, dispatch } = usePanel();
  const things = view.things!;
  const selected = view.selection?.kind === 'thing' && template.components.some((c) => c.id === (view.selection as { id: string }).id) ? (view.selection as { id: string }).id : null;
  const op = (o: ThingOp) => dispatch({ type: 'edit', op: o });
  const [adding, setAdding] = useState(false);
  const total = template.components.reduce((n, c) => n + c.copies, 0);
  const imageAssets = things.assets.filter((a) => a.type === 'image');

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="data-table">
      <div className="chrome flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line px-2 py-1.5">
        <Select aria-label="Template" value={template.id} onChange={(e) => dispatchTemplate(e.target.value)} className="h-7 rounded-md py-0 text-[0.8125rem]" wrapperClassName="w-44">
          {things.templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
        <ToolButton onClick={() => op({ op: 'add-component', template: template.id })} icon={<Plus className="size-3.5" />}>
          Add a row
        </ToolButton>
        <ToolButton onClick={() => dispatch({ type: 'import-csv', template: template.id })} icon={<FileUp className="size-3.5" />} title="Rows with an ID already in the table update it; the rest are added. Columns that match no field become fields.">
          Import CSV…
        </ToolButton>
        <ToolButton disabled={!selected} onClick={() => selected && op({ op: 'duplicate-components', ids: [selected] })} icon={<Copy className="size-3.5" />}>
          Duplicate
        </ToolButton>
        <ToolButton disabled={!selected} onClick={() => selected && dispatch({ type: 'delete-thing', id: selected })} icon={<Trash2 className="size-3.5" />}>
          Delete
        </ToolButton>
        <div className="flex-1" />
        <span className="text-[0.75rem] text-muted tabular-nums">
          {template.components.length} {template.components.length === 1 ? 'row' : 'rows'}, {total} {total === 1 ? 'copy' : 'copies'}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="border-separate border-spacing-0 text-[0.8125rem]">
          <thead className="sticky top-0 z-10 bg-surface">
            <tr>
              <Th className="w-10" />
              <Th>ID</Th>
              <Th>Name</Th>
              <Th>Copies</Th>
              <Th>Tags</Th>
              <Th>Visibility</Th>
              {template.fields.map((f, i) => (
                <FieldHeader key={f.key} field={f} first={i === 0} last={i === template.fields.length - 1} onMove={(by) => op({ op: 'move-field', template: template.id, key: f.key, by })} />
              ))}
              <Th>
                {adding ? (
                  <NewField
                    onDone={(name) => {
                      setAdding(false);
                      if (name) op({ op: 'add-field', template: template.id, name });
                    }}
                  />
                ) : (
                  <button type="button" onClick={() => setAdding(true)} className="flex items-center gap-1 text-muted hover:text-ink" title="Add a field: a column whose values the faces can show">
                    <Plus className="size-3.5" /> Field
                  </button>
                )}
              </Th>
            </tr>
          </thead>
          <tbody>
            {template.components.map((c) => (
              <tr key={c.id} className={cx('group', c.id === selected && 'bg-navy/[0.06]')} data-testid={`row-${c.id}`}>
                <td className="border-b border-line px-1.5 py-0.5">
                  <button type="button" aria-label={`Select ${c.id}`} onClick={() => dispatch({ type: 'select', selection: { kind: 'thing', id: c.id } })} className="block">
                    <Thumb template={template} component={c} />
                  </button>
                </td>
                <Td className="min-w-52">
                  <Cell label="ID" value={c.id} mono onCommit={(v) => v.trim() !== c.id && dispatch({ type: 'edit', op: { op: 'rename', from: c.id, to: v.trim() } })} onFocus={() => dispatch({ type: 'select', selection: { kind: 'thing', id: c.id } })} />
                </Td>
                <Td>
                  <Cell label="Name" value={c.name} onCommit={(v) => op({ op: 'set-component', id: c.id, name: v })} onFocus={() => dispatch({ type: 'select', selection: { kind: 'thing', id: c.id } })} />
                </Td>
                <Td>
                  <Cell
                    label="Copies"
                    value={String(c.copies)}
                    mono
                    narrow
                    check={(v) => /^\d+$/.test(v.trim()) && Number(v) >= 0}
                    onCommit={(v) => op({ op: 'set-component', id: c.id, copies: Number(v.trim()) })}
                    onFocus={() => dispatch({ type: 'select', selection: { kind: 'thing', id: c.id } })}
                  />
                </Td>
                <Td>
                  <Cell label="Tags" value={c.tags.join(' ')} mono onCommit={(v) => op({ op: 'set-component', id: c.id, tags: v })} onFocus={() => dispatch({ type: 'select', selection: { kind: 'thing', id: c.id } })} />
                </Td>
                <Td className="min-w-36">
                  <select
                    aria-label="Visibility"
                    value={c.visibility ?? ''}
                    onChange={(e) => op({ op: 'set-component', id: c.id, visibility: (e.target.value || null) as Visibility | null })}
                    className="h-7 w-full rounded-md bg-transparent px-1.5 outline-none hover:bg-raised focus:bg-surface focus:ring-2 focus:ring-navy/20"
                  >
                    <option value="">{VISIBILITY_LABEL[template.visibility]} (template)</option>
                    {VISIBILITIES.map((v) => (
                      <option key={v} value={v}>
                        {VISIBILITY_LABEL[v]}
                      </option>
                    ))}
                  </select>
                </Td>
                {template.fields.map((f) => (
                  <Td key={f.key}>
                    {f.type === 'image' ? (
                      <select
                        aria-label={f.name}
                        value={c.values[f.key] ?? ''}
                        onChange={(e) => op({ op: 'set-component', id: c.id, values: { [f.key]: e.target.value } })}
                        className="h-7 w-full rounded-md bg-transparent px-1.5 outline-none hover:bg-raised focus:bg-surface focus:ring-2 focus:ring-navy/20"
                      >
                        <option value="">None</option>
                        {imageAssets.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.file.replace(/^assets\//, '')}
                          </option>
                        ))}
                        {c.values[f.key] && !imageAssets.some((a) => a.id === c.values[f.key]) && <option value={c.values[f.key]}>{c.values[f.key]} (missing)</option>}
                      </select>
                    ) : (
                      <Cell
                        label={f.name}
                        value={c.values[f.key] ?? ''}
                        mono={f.type === 'number'}
                        check={f.type === 'number' ? (v) => v.trim() === '' || Number.isFinite(Number(v)) : undefined}
                        onCommit={(v) => op({ op: 'set-component', id: c.id, values: { [f.key]: v } })}
                        onFocus={() => dispatch({ type: 'select', selection: { kind: 'thing', id: c.id } })}
                      />
                    )}
                  </Td>
                ))}
                <Td />
              </tr>
            ))}
          </tbody>
        </table>
        {template.components.length === 0 && <p className="p-3 text-sm text-muted">No rows yet. Add one, or import a CSV whose first line names the columns.</p>}
      </div>
    </div>
  );
}

function ToolButton({ children, icon, onClick, disabled, title }: { children: string; icon: React.ReactNode; onClick: () => void; disabled?: boolean; title?: string }) {
  return (
    <button type="button" title={title} disabled={disabled} onClick={onClick} className="flex h-7 items-center gap-1 rounded-md px-2 text-[0.8125rem] hover:bg-raised disabled:pointer-events-none disabled:opacity-40">
      {icon} {children}
    </button>
  );
}

function Th({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <th className={cx('whitespace-nowrap border-b border-line px-2 py-1.5 text-left text-[0.75rem] font-semibold text-muted', className)}>{children}</th>;
}

function Td({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <td className={cx('min-w-28 border-b border-line px-0.5 py-0.5 align-middle', className)}>{children}</td>;
}

function FieldHeader({ field, first, last, onMove }: { field: Field; first: boolean; last: boolean; onMove: (by: number) => void }) {
  return (
    <Th>
      <span className="group/h flex items-center gap-1">
        <span title={`{${field.key}} · ${field.type}${field.face ? ` · on ${field.face}` : ''}`}>{field.name}</span>
        <span className="font-mono text-[0.6875rem] font-normal opacity-70">{field.type === 'number' ? '#' : field.type === 'image' ? 'img' : ''}</span>
        <span className="ml-auto flex opacity-0 group-hover/h:opacity-100">
          {!first && (
            <button type="button" aria-label={`Move ${field.name} left`} onClick={() => onMove(-1)} className="hover:text-ink">
              <ArrowLeft className="size-3" />
            </button>
          )}
          {!last && (
            <button type="button" aria-label={`Move ${field.name} right`} onClick={() => onMove(1)} className="hover:text-ink">
              <ArrowRight className="size-3" />
            </button>
          )}
        </span>
      </span>
    </Th>
  );
}

function NewField({ onDone }: { onDone: (name: string | null) => void }) {
  const [text, setText] = useState('');
  const done = useRef(false);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      autoFocus
      aria-label="New field name"
      placeholder="Field name"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => finish(text.trim() || null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(text.trim() || null);
        if (e.key === 'Escape') finish(null);
      }}
      className="h-7 w-32 rounded-md border border-line bg-surface px-1.5 font-normal text-ink outline-none focus:border-navy"
    />
  );
}

/** A table cell's text: kept on Return or blur, put back on Escape, refused (and put back) when `check` fails. */
function Cell({ value, onCommit, label, mono, narrow, check, onFocus }: { value: string; onCommit: (v: string) => void; label: string; mono?: boolean; narrow?: boolean; check?: (v: string) => boolean; onFocus?: () => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const bad = check ? !check(text) : false;
  return (
    <input
      aria-label={label}
      value={text}
      spellCheck={false}
      onFocus={onFocus}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text === value) return;
        if (bad) return setText(value);
        onCommit(text);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setText(value);
          e.stopPropagation();
          requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
        }
      }}
      className={cx(
        'h-7 w-full rounded-md bg-transparent px-1.5 outline-none hover:bg-raised focus:bg-surface focus:ring-2 focus:ring-navy/20',
        mono && 'font-mono text-[0.75rem]',
        narrow && 'w-16',
        bad && 'text-accent ring-2 ring-accent/40',
      )}
    />
  );
}

/** A small picture of a component's first face. */
function Thumb({ template, component }: { template: Template; component: Component }) {
  return <FaceCanvas template={template} component={component} maxW={40} maxH={28} className="mx-auto block" />;
}
