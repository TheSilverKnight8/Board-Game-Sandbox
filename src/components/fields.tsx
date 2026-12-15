import { useEffect, useState, type ReactNode } from 'react';
import { formatLength, parseLength, type Unit } from '../lib/board/units';
import { SWATCHES } from '../lib/board/model';
import { cx, Input } from './ui';

/**
 * Fields for the properties panel and dialogs. Text fields keep a change on Return or
 * when they lose focus; Escape puts the old value back.
 */

function useCommitted(value: string) {
  const [text, setText] = useState(value);
  useEffect(() => {
    setText(value);
  }, [value]);
  return [text, setText] as const;
}

function keys(reset: () => void) {
  return (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
    if (e.key === 'Escape') {
      reset();
      e.stopPropagation();
      requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
    }
  };
}

export function TextField({ value, onCommit, label, className, placeholder }: { value: string; onCommit: (v: string) => void; label: string; className?: string; placeholder?: string }) {
  const [text, setText] = useCommitted(value);
  return (
    <Input
      aria-label={label}
      value={text}
      placeholder={placeholder}
      className={cx('h-9 rounded-lg', className)}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onCommit(text)}
      onKeyDown={keys(() => setText(value))}
    />
  );
}

/** A length in the project's unit. Typed values may name another unit ("63.5mm", "2 1/2 in"). */
export function LengthField({ mm, unit, onCommit, label, min = 0, className }: { mm: number; unit: Unit; onCommit: (mm: number) => void; label: string; min?: number; className?: string }) {
  const shown = formatLength(mm, unit, true);
  const [text, setText] = useCommitted(shown);
  const [bad, setBad] = useState(false);
  return (
    <div className={cx('relative', className)}>
      <Input
        aria-label={label}
        value={text}
        className={cx('h-9 rounded-lg pr-9 font-mono text-[0.8125rem]', bad && 'border-accent')}
        onChange={(e) => {
          setText(e.target.value);
          setBad(false);
        }}
        onBlur={() => {
          if (text === shown) return;
          const v = parseLength(text, unit);
          if (v === null || v < min) {
            setBad(true);
            setText(shown);
            return;
          }
          onCommit(v);
        }}
        onKeyDown={keys(() => setText(shown))}
      />
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[0.75rem] text-muted">{unit}</span>
    </div>
  );
}

export function CountField({ value, onCommit, label, min = 1, max = 99, className }: { value: number; onCommit: (n: number) => void; label: string; min?: number; max?: number; className?: string }) {
  const [text, setText] = useCommitted(String(value));
  return (
    <Input
      aria-label={label}
      inputMode="numeric"
      value={text}
      className={cx('h-9 rounded-lg font-mono text-[0.8125rem]', className)}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const n = Math.round(Number(text));
        if (!Number.isFinite(n) || text.trim() === '') return setText(String(value));
        const clamped = Math.min(max, Math.max(min, n));
        setText(String(clamped));
        if (clamped !== value) onCommit(clamped);
      }}
      onKeyDown={keys(() => setText(String(value)))}
    />
  );
}

/** An ID with its rename: refused renames show why and put the old ID back. */
export function IdField({ id, onRename, problem }: { id: string; onRename: (to: string) => void; problem?: (to: string) => string | null }) {
  const [text, setText] = useCommitted(id);
  const [why, setWhy] = useState<string | null>(null);
  return (
    <div>
      <Input
        aria-label="ID"
        value={text}
        spellCheck={false}
        className={cx('h-9 rounded-lg font-mono text-[0.8125rem]', why && 'border-accent')}
        onChange={(e) => {
          setText(e.target.value);
          setWhy(null);
        }}
        onBlur={() => {
          const to = text.trim();
          if (to === id) return;
          const p = problem?.(to) ?? null;
          if (p) {
            setWhy(p);
            setText(id);
            return;
          }
          onRename(to);
          // Shows the old ID until the rename comes back (or the console says why it could not be made).
          setText(id);
        }}
        onKeyDown={keys(() => {
          setText(id);
          setWhy(null);
        })}
      />
      {why && <p className="mt-1 text-[0.75rem] text-accent">{why}</p>}
    </div>
  );
}

export function ColorField({ value, onChange, allowNone, noneLabel = 'None' }: { value: string | null; onChange: (c: string | null) => void; allowNone?: boolean; noneLabel?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {allowNone && (
        <button
          type="button"
          onClick={() => onChange(null)}
          className={cx('h-6 rounded-md border px-2 text-[0.6875rem] text-muted', value === null ? 'border-accent text-ink' : 'border-line hover:text-ink')}
        >
          {noneLabel}
        </button>
      )}
      {SWATCHES.map((c) => (
        <button
          key={c}
          type="button"
          title={c}
          aria-label={`Colour ${c}`}
          onClick={() => onChange(c)}
          className={cx('size-6 rounded-md border', value === c ? 'border-accent ring-2 ring-accent/40' : 'border-line')}
          style={{ background: c }}
        />
      ))}
      <label className="relative size-6 cursor-pointer overflow-hidden rounded-md border border-line" title="Another colour">
        <input type="color" aria-label="Another colour" value={value ?? '#8a8f98'} onChange={(e) => onChange(e.target.value.toLowerCase())} className="absolute -inset-2 size-10 cursor-pointer opacity-0" />
        <span className="flex size-full items-center justify-center text-[0.75rem] text-muted">+</span>
      </label>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div>
      <div className="label-caps text-[0.6875rem] text-muted">{label}</div>
      <div className="mt-1 text-[0.875rem]">{children}</div>
      {hint && <p className="mt-1 text-[0.75rem] text-muted">{hint}</p>}
    </div>
  );
}

export function Check({ checked, onChange, children, disabled }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return (
    <label className={cx('flex items-center gap-2 text-[0.875rem]', disabled ? 'opacity-50' : 'cursor-pointer')}>
      <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}
