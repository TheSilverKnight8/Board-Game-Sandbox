import type { ReactNode } from 'react';
import { ScrollText } from 'lucide-react';
import { idKind, isValidId } from '../lib/project/ids';
import type { Unit } from '../lib/board/units';
import { LengthField } from '../components/fields';
import { Button, Select } from '../components/ui';
import { usePanel } from './context';

/** Small pieces the properties panels share. */

export function Path({ children }: { children: string }) {
  return <span className="select-text break-all font-mono text-[0.75rem] text-ink">{children}</span>;
}

export function Mono({ children }: { children: ReactNode }) {
  return <span className="select-text break-all font-mono text-[0.8125rem]">{children}</span>;
}

export function Actions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-1.5 pt-1">{children}</div>;
}

export function Act({ onClick, children, danger, title }: { onClick: () => void; children: ReactNode; danger?: boolean; title?: string }) {
  return (
    <Button size="xs" variant={danger ? 'ghost' : 'secondary'} onClick={onClick} title={title} className={danger ? 'text-accent' : undefined}>
      {children}
    </Button>
  );
}

/** A link to another board thing: selects it and brings it into view. */
export function Ref({ id, label }: { id: string; label?: string }) {
  const { dispatch } = usePanel();
  return (
    <button
      type="button"
      className="font-mono text-[0.8125rem] text-navy underline decoration-line underline-offset-2 hover:decoration-accent"
      onClick={() => {
        dispatch({ type: 'select', selection: { kind: 'board', ids: [id] } });
        dispatch({ type: 'show', ids: [id] });
      }}
    >
      {label ?? id}
    </button>
  );
}

export function idProblemLocal(from: string, to: string): string | null {
  if (!isValidId(to)) return 'An ID is a kind and a name joined by a dot, in lowercase letters, digits and underscores.';
  if (idKind(to) !== idKind(from)) return `This ID must start with "${idKind(from)}.".`;
  return null;
}

export function TypeSelect({ value, types, onChange, label, mixed }: { value: string | null; types: { id: string; name: string }[]; onChange: (v: string | null) => void; label: string; mixed?: boolean }) {
  return (
    <Select aria-label={label} value={mixed ? '__mixed' : value ?? ''} onChange={(e) => e.target.value !== '__mixed' && onChange(e.target.value || null)} className="h-9 rounded-lg py-0 text-[0.875rem]">
      {mixed && <option value="__mixed">Mixed types</option>}
      <option value="">No type</option>
      {types.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </Select>
  );
}

export function XY({ x, y, unit, onCommit, labels }: { x: number; y: number; unit: Unit; onCommit: (x: number, y: number) => void; labels: [string, string] }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <LengthField label={labels[0]} mm={x} unit={unit} min={-1e7} onCommit={(v) => onCommit(v, y)} />
      <LengthField label={labels[1]} mm={y} unit={unit} min={-1e7} onCommit={(v) => onCommit(x, v)} />
    </div>
  );
}

/** Opens the rules written on a stage, type, template or component, making the file when there is none. */
export function RulesAct({ id }: { id: string }) {
  const { view, dispatch } = usePanel();
  const f = view.rules?.files.find((x) => x.owner === id);
  return (
    <Act onClick={() => dispatch({ type: 'rules-for', owner: id })} title={f ? `Opens ${f.path} in the Rules tab` : 'Writes rules on it, in a file of its own'}>
      <ScrollText className="size-3.5" /> Rules{f?.errors ? ` (${f.errors} ${f.errors === 1 ? 'error' : 'errors'})` : ''}
    </Act>
  );
}
