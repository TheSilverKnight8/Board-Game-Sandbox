import { useEffect, useRef } from 'react';
import { FilePlus2, FileText } from 'lucide-react';
import { autocompletion, completionKeymap, type Completion as CmCompletion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { indentService, indentUnit } from '@codemirror/language';
import { lintGutter, setDiagnostics, type Diagnostic } from '@codemirror/lint';
import { Annotation, Compartment, EditorState, RangeSetBuilder } from '@codemirror/state';
import { Decoration, drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { Button, Select } from '../components/ui';
import type { Completion, RulesEditorView } from '../lib/lang/editorView';
import { tokenize } from '../lib/lang/tokens';
import type { PanelAction } from '../lib/store';
import { usePanel } from './context';

/**
 * The Rules tab (SPEC: a text editor with syntax highlighting, autocomplete and live
 * errors). Built on CodeMirror 6 (builder's choice). What is typed goes into the design
 * as an edit, so it shares the undo history and is saved with Cmd+S; while the editor has
 * the focus it keeps its own finer undo.
 */
export function RulesPanel() {
  const { view, dispatch } = usePanel();
  const r = view.rules;
  if (!view.open || !r) return <p className="p-3 text-sm text-muted">No project is open.</p>;
  const open = r.open;
  const locked = !!view.play;
  return (
    <div className="flex h-full flex-col" data-testid="rules-panel">
      <div className="chrome flex h-9 shrink-0 items-center gap-2 border-b border-line px-2">
        <Select
          aria-label="Rules file"
          value={open?.path ?? ''}
          onChange={(e) => e.target.value && dispatch({ type: 'open-rules', path: e.target.value })}
          className="h-7 max-w-72 rounded-md py-0 text-[0.8125rem]"
        >
          {!open && <option value="">Choose a rules file…</option>}
          {r.files.map((f) => (
            <option key={f.path} value={f.path}>
              {f.name}
              {f.errors ? ` (${f.errors} ${f.errors === 1 ? 'error' : 'errors'})` : ''}
            </option>
          ))}
        </Select>
        <Button size="xs" variant="ghost" onClick={() => dispatch({ type: 'new-rules' })} disabled={locked} title="A new file of the game’s own rules">
          <FilePlus2 className="size-3.5" /> New file
        </Button>
        <div className="flex-1" />
        {open && <ProblemCount file={open} />}
        {locked && <span className="text-[0.75rem] text-muted">Stop the playtest to edit the rules.</span>}
      </div>
      {open ? (
        <RulesEditor key={open.path} file={open} readOnly={locked} dispatch={dispatch} />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted">
          <FileText className="size-6" />
          <p>{r.files.length ? 'Choose a rules file above, or in the project tree.' : 'The game has no rules yet.'}</p>
          <p className="max-w-md text-[0.8125rem]">The game’s own rules are files of their own (New file). Rules written on a stage, a type, a template or a component open from its properties.</p>
        </div>
      )}
    </div>
  );
}

function ProblemCount({ file }: { file: RulesEditorView }) {
  const errors = file.problems.filter((p) => p.severity === 'error').length;
  const warnings = file.problems.length - errors;
  if (!file.problems.length) return <span className="text-[0.75rem] text-navy" data-testid="rules-status">No problems</span>;
  return (
    <span className="text-[0.75rem] text-danger" data-testid="rules-status" title={file.problems.map((p) => `Line ${p.line}: ${p.message}`).join('\n')}>
      {errors > 0 && `${errors} ${errors === 1 ? 'error' : 'errors'}`}
      {errors > 0 && warnings > 0 && ', '}
      {warnings > 0 && <span className="text-warn">{`${warnings} ${warnings === 1 ? 'warning' : 'warnings'}`}</span>}
    </span>
  );
}

// ---------------------------------------------------------------------------------
// The editor

/** Marks a change that came from the design (an undo, a rename), not from typing. */
const fromDesign = Annotation.define<boolean>();

const marks = {
  keyword: Decoration.mark({ class: 'cm-rk' }),
  type: Decoration.mark({ class: 'cm-rt' }),
  number: Decoration.mark({ class: 'cm-rn' }),
  text: Decoration.mark({ class: 'cm-rs' }),
  comment: Decoration.mark({ class: 'cm-rc' }),
};

/** Where the comments are: from a # outside quotes to the end of its line. */
function comments(text: string): [number, number][] {
  const out: [number, number][] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') quoted = false;
    else if (c === '\\' && quoted) i++;
    else if (c === '"') quoted = !quoted;
    else if (c === '#' && !quoted) {
      const end = text.indexOf('\n', i);
      out.push([i, end < 0 ? text.length : end]);
      i = end < 0 ? text.length : end - 1;
    }
  }
  return out;
}

/** Colours words the way the language reads them, from its own tokenizer. */
function highlight(state: EditorState): DecorationSet {
  const text = state.doc.toString();
  const spans: [number, number, Decoration][] = [];
  for (const t of tokenize(text).tokens) {
    const m = t.kind === 'keyword' || t.kind === 'type' || t.kind === 'number' || t.kind === 'text' ? marks[t.kind] : null;
    if (m && t.to > t.from) spans.push([t.from, t.to, m]);
  }
  for (const [from, to] of comments(text)) if (to > from) spans.push([from, to, marks.comment]);
  spans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const b = new RangeSetBuilder<Decoration>();
  let end = 0;
  for (const [from, to, m] of spans) {
    if (from < end) continue;
    b.add(from, to, m);
    end = to;
  }
  return b.finish();
}

const highlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = highlight(view.state);
    }
    update(u: ViewUpdate) {
      if (u.docChanged) this.decorations = highlight(u.state);
    }
  },
  { decorations: (v) => v.decorations },
);

/** A new line keeps the indentation, one step more after a line ending with a colon. */
const indentation = indentService.of((cx, pos) => {
  const line = cx.lineAt(pos, -1);
  const text = line.text.slice(0, Math.max(0, pos - line.from));
  const own = /^ */.exec(line.text)![0].length;
  return text.replace(/#.*$/, '').trimEnd().endsWith(':') ? own + 4 : own;
});

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '0.8125rem', backgroundColor: 'var(--surface)', color: 'var(--ink)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.55' },
  '.cm-gutters': { backgroundColor: 'var(--bg)', color: 'var(--muted)', borderRight: '1px solid var(--line)' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--raised) 55%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--raised)' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: 'color-mix(in srgb, var(--accent) 18%, transparent)' },
  '.cm-rk': { color: 'var(--navy)', fontWeight: '600' },
  '.cm-rt': { color: '#9a2a2a' },
  '.cm-rn': { color: '#4f6a1f' },
  '.cm-rs': { color: '#7a5a12' },
  '.cm-rc': { color: 'var(--muted)', fontStyle: 'italic' },
  '.cm-tooltip': { backgroundColor: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--ink)' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--navy)', color: 'var(--bg)' },
  '.cm-completionInfo': { maxWidth: '22rem', fontFamily: 'var(--font-sans)' },
  '.cm-completionDetail': { color: 'var(--muted)', fontStyle: 'normal', marginLeft: '0.75em' },
});

const NAME = /^[A-Za-z0-9_]*$/;

function toCm(c: Completion): CmCompletion {
  return { label: c.label, type: c.type === 'event' ? 'function' : c.type, detail: c.detail, info: c.info };
}

/** Completion from the checker's view of the file: names, members after a dot, IDs, events after on. */
function completer(latest: { current: RulesEditorView }) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const data = latest.current.complete;
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, ctx.pos - line.from);
    const uncommented = comments(before);
    if (uncommented.length) return null;
    if ((before.match(/"/g)?.length ?? 0) % 2 === 1) return null;
    const dot = /([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*([A-Za-z0-9_]*)$/.exec(before);
    if (dot) {
      const head = dot[1];
      const from = ctx.pos - dot[2].length;
      const chained = before[before.length - dot[0].length - 1] === '.';
      const local = chained ? null : localAt(latest.current, head, ctx.pos);
      const options = chained ? data.anyMembers : local ? local : data.ids[head] ?? data.builtins[head] ?? data.anyMembers;
      return { from, options: options.map(toCm), validFor: NAME };
    }
    const word = ctx.matchBefore(/[A-Za-z_][A-Za-z0-9_]*/);
    if (!word && !ctx.explicit) return null;
    const from = word ? word.from : ctx.pos;
    if (/^\s*(on|before|after)\s+[A-Za-z_]*$/.test(before)) return { from, options: data.events.map(toCm), validFor: NAME };
    const locals = data.scopes
      .filter((s) => s.from <= ctx.pos && ctx.pos <= s.to + 1)
      .flatMap((s) => s.names.filter((n) => n.at <= ctx.pos))
      .map((n): CmCompletion => ({ label: n.name, type: 'variable', detail: n.detail, boost: 2 }));
    const seen = new Set<string>();
    const options = [...locals, ...data.words.map(toCm)].filter((o) => !seen.has(o.label) && !!seen.add(o.label));
    return { from, options, validFor: NAME };
  };
}

function localAt(file: RulesEditorView, name: string, pos: number): Completion[] | null {
  for (const s of file.complete.scopes) {
    if (pos < s.from || pos > s.to + 1) continue;
    const n = [...s.names].reverse().find((x) => x.name === name && x.at <= pos);
    if (n) return n.members;
  }
  return null;
}

function diagnostics(file: RulesEditorView, length: number): Diagnostic[] {
  return file.problems.map((p) => {
    const from = Math.min(p.from, length);
    return { from, to: Math.max(from, Math.min(p.to, length)), severity: p.severity, message: p.message };
  });
}

function RulesEditor({ file, readOnly, dispatch }: { file: RulesEditorView; readOnly: boolean; dispatch: (a: PanelAction) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const cm = useRef<EditorView | null>(null);
  const latest = useRef(file);
  latest.current = file;
  const send = useRef(dispatch);
  send.current = dispatch;
  /** Texts sent to the design that have not come back yet, so a late echo does not undo newer typing. */
  const sent = useRef<string[]>([]);
  const visit = useRef(Date.now());
  const editable = useRef(new Compartment());

  useEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: file.text,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          drawSelection(),
          history(),
          indentUnit.of('    '),
          indentation,
          EditorState.tabSize.of(4),
          keymap.of([...completionKeymap, indentWithTab, ...defaultKeymap, ...historyKeymap]),
          autocompletion({ override: [completer(latest)], icons: false }),
          lintGutter(),
          highlighter,
          theme,
          editable.current.of([EditorView.editable.of(!readOnly), EditorState.readOnly.of(readOnly)]),
          EditorView.contentAttributes.of({ 'aria-label': `Rules: ${file.name}`, 'data-testid': 'rules-editor' }),
          EditorView.domEventHandlers({
            focus: () => {
              visit.current = Date.now();
            },
          }),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged || u.transactions.some((t) => t.annotation(fromDesign))) return;
            const text = u.state.doc.toString();
            sent.current = [...sent.current.slice(-50), text];
            send.current({ type: 'type-rules', path: latest.current.path, text, visit: visit.current });
          }),
        ],
      }),
    });
    cm.current = view;
    view.dispatch(setDiagnostics(view.state, diagnostics(file, view.state.doc.length)));
    return () => {
      view.destroy();
      cm.current = null;
    };
    // The editor is made once per file (the panel keys it by path).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The design's text: an echo of typing, or a change from elsewhere (undo, a rename).
  useEffect(() => {
    const view = cm.current;
    if (!view) return;
    const doc = view.state.doc.toString();
    if (file.text === doc) sent.current = [];
    else if (sent.current.includes(file.text)) return;
    else {
      sent.current = [];
      const head = Math.min(view.state.selection.main.head, file.text.length);
      view.dispatch({ changes: { from: 0, to: doc.length, insert: file.text }, selection: { anchor: head }, annotations: fromDesign.of(true) });
    }
    view.dispatch(setDiagnostics(view.state, diagnostics(file, view.state.doc.length)));
  }, [file]);

  useEffect(() => {
    cm.current?.dispatch({ effects: editable.current.reconfigure([EditorView.editable.of(!readOnly), EditorState.readOnly.of(readOnly)]) });
  }, [readOnly]);

  return <div ref={host} className="min-h-0 flex-1 overflow-hidden" />;
}
