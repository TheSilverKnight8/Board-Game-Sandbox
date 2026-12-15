import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button, Input, cx } from './ui';

/**
 * In-app dialogs in the Portal style, opened from anywhere with a promise that settles
 * when the person answers. One at a time; Escape is the same as Cancel.
 */

type Variant = 'primary' | 'secondary' | 'navy' | 'ghost' | 'danger';
interface Choice<T> {
  label: string;
  value: T;
  variant?: Variant;
}

type Open =
  | { id: number; kind: 'choice'; title: string; message: ReactNode; choices: Choice<unknown>[]; cancel: unknown; resolve: (v: unknown) => void }
  | { id: number; kind: 'text'; title: string; label: string; value: string; confirm: string; resolve: (v: string | null) => void }
  | { id: number; kind: 'custom'; render: (close: (v: unknown) => void) => ReactNode; resolve: (v: unknown) => void };

let current: Open | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function show(d: Open) {
  // A dialog opened while another is up replaces it; the first one is cancelled.
  if (current) settle(current, undefined);
  current = d;
  emit();
}

function settle(d: Open, value: unknown) {
  if (current?.id === d.id) {
    current = null;
    emit();
  }
  if (d.kind === 'choice') d.resolve(value === undefined ? d.cancel : value);
  else if (d.kind === 'text') d.resolve((value as string | null | undefined) ?? null);
  else d.resolve(value ?? null);
}

/** Asks a question with buttons. Resolves to the chosen value, or `cancel` on Escape. */
export function choose<T>(title: string, message: ReactNode, choices: Choice<T>[], cancel: T): Promise<T> {
  return new Promise((resolve) => show({ id: nextId++, kind: 'choice', title, message, choices: choices as Choice<unknown>[], cancel, resolve: resolve as (v: unknown) => void }));
}

export function promptText(title: string, label: string, value: string, confirm = 'OK'): Promise<string | null> {
  return new Promise((resolve) => show({ id: nextId++, kind: 'text', title, label, value, confirm, resolve }));
}

/** The browser stand-in for the Mac's file and folder pickers: type a path. */
export function promptPath(title: string, value: string): Promise<string | null> {
  return promptText(title, 'Path', value, 'Choose').then((v) => (v && v.trim() ? v.trim() : null));
}

/** A dialog with its own content. `close(value)` settles it; Escape settles it with null. */
export function openDialog<T>(render: (close: (v: T | null) => void) => ReactNode): Promise<T | null> {
  return new Promise((resolve) => show({ id: nextId++, kind: 'custom', render: render as (close: (v: unknown) => void) => ReactNode, resolve: resolve as (v: unknown) => void }));
}

function useCurrent() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

export function DialogFrame({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className={cx('w-full max-w-md animate-rise rounded-2xl border border-line bg-surface p-6 shadow-pop', className)}>
      <h2 className="text-2xl">{title}</h2>
      {children}
    </div>
  );
}

function TextDialog({ d }: { d: Extract<Open, { kind: 'text' }> }) {
  const [value, setValue] = useState(d.value);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.select();
  }, []);
  return (
    <DialogFrame title={d.title}>
      <form
        className="mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          settle(d, value);
        }}
      >
        <label className="label-caps text-muted" htmlFor="dialog-text">
          {d.label}
        </label>
        <Input id="dialog-text" ref={ref} value={value} onChange={(e) => setValue(e.target.value)} className="mt-1.5" autoFocus spellCheck={false} />
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => settle(d, null)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            {d.confirm}
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}

export function DialogHost() {
  const d = useCurrent();
  useEffect(() => {
    if (!d) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        settle(d, undefined);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [d]);
  if (!d) return null;
  return (
    <div className="chrome fixed inset-0 z-50 flex animate-fade items-center justify-center bg-navy/25 p-6">
      {d.kind === 'choice' && (
        <DialogFrame title={d.title}>
          <div className="mt-3 text-[0.9375rem] leading-relaxed text-muted">{d.message}</div>
          <div className="mt-6 flex justify-end gap-2">
            {d.choices.map((c, i) => (
              <Button key={c.label} variant={c.variant ?? 'secondary'} autoFocus={i === d.choices.length - 1} onClick={() => settle(d, c.value)}>
                {c.label}
              </Button>
            ))}
          </div>
        </DialogFrame>
      )}
      {d.kind === 'text' && <TextDialog key={d.id} d={d} />}
      {d.kind === 'custom' && <div key={d.id}>{d.render((v) => settle(d, v))}</div>}
    </div>
  );
}
