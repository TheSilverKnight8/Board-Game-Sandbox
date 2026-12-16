import { indexOf, type BoardDoc } from '../board/model';
import { kindName, membersOf, type Env, type PropInfo } from './env';
import { BUILTIN_VALUES, EVENTS, FUNCTIONS, LIBRARY_PATH } from './library';
import { compile, lineCol, rulesOwnerId, type Program, type SourceFile } from './program';
import { rulesBaseName } from './source';
import { KEYWORD_MEANING, KEYWORDS } from './tokens';
import { describeTy, NAMED_TYPES, type Ty } from './types';

/**
 * What the Rules tab and the project tree show of the rules (SPEC: a text editor with
 * live errors and autocomplete): plain data, worked out from the checker, so the panel
 * works the same docked and in a window of its own.
 */

export type CompletionKind = 'keyword' | 'variable' | 'function' | 'type' | 'property' | 'constant' | 'event';

export interface Completion {
  label: string;
  type: CompletionKind;
  /** A short note beside it: its type. */
  detail?: string;
  /** What it is, shown beside the list. */
  info?: string;
}

export interface EditorProblem {
  from: number;
  to: number;
  line: number;
  col: number;
  message: string;
  severity: 'error' | 'warning';
}

export interface RulesFileView {
  path: string;
  /** How the tree names it: the file's name, or what it is written on. */
  name: string;
  /** The ID it is written on, or null for the game's own. */
  owner: string | null;
  errors: number;
  warnings: number;
}

export interface RulesEditorView {
  path: string;
  text: string;
  name: string;
  /** What it is written on, in words ("Stage: Round"), or null. */
  ownerLabel: string | null;
  problems: EditorProblem[];
  complete: {
    /** Anywhere a name can go: keywords, built-in values and functions, defines, types. */
    words: Completion[];
    /** After on, before or after. */
    events: Completion[];
    /** After an ID's first part and a dot (node., stage.): the IDs. */
    ids: Record<string, Completion[]>;
    /** Names a rule brings into being, from where each is made to the end of its rule. */
    scopes: { from: number; to: number; names: { name: string; at: number; detail: string; members: Completion[] }[] }[];
    /** After actor., turn., game., self.: their members. */
    builtins: Record<string, Completion[]>;
    /** After any other name and a dot: every member a value might have. */
    anyMembers: Completion[];
  };
}

export interface RulesView {
  files: RulesFileView[];
  /** IDs that have rules written on them, for a mark in the tree and the Rules buttons. */
  owners: string[];
  errors: number;
  open: RulesEditorView | null;
}

let last: { doc: BoardDoc; prog: Program } | null = null;

/** The rules compiled for a design; the same design gives the same program back. */
export function programFor(doc: BoardDoc): Program {
  if (last && last.doc === doc) return last.prog;
  const prog = compile(doc, doc.rules);
  last = { doc, prog };
  return prog;
}

function ownerWords(doc: BoardDoc, id: string): string {
  const index = indexOf(doc);
  const stage = index.stages.get(id);
  if (stage) return `Stage: ${stage.name}`;
  const nt = doc.nodeTypes.find((t) => t.id === id);
  if (nt) return `Node type: ${nt.name}`;
  const ct = doc.channelTypes.find((t) => t.id === id);
  if (ct) return `Channel type: ${ct.name}`;
  const t = index.templates.get(id);
  if (t) return `Template: ${t.name}`;
  const c = index.components.get(id);
  if (c) return `Component: ${c.component.name || id}`;
  return id;
}

function counts(f: SourceFile) {
  return { errors: f.problems.filter((p) => p.severity === 'error').length, warnings: f.problems.filter((p) => p.severity === 'warning').length };
}

const members = (env: Env, props: ReadonlyMap<string, PropInfo[]>, ty: Ty): Completion[] =>
  membersOf(env, props, ty).map(({ name, member }) => ({
    label: name,
    type: member.how === 'property' ? 'property' : member.how === 'resource' || member.how === 'seat_node' ? 'constant' : 'property',
    detail: describeTy(member.ty, kindName(env)),
    info: member.doc || undefined,
  }));

export function rulesView(doc: BoardDoc, open: string | null): RulesView {
  const prog = programFor(doc);
  const own = prog.files.filter((f) => f.path !== LIBRARY_PATH);
  const files: RulesFileView[] = own.map((f) => {
    const owner = rulesOwnerId(f.path);
    return { path: f.path, name: owner ? ownerWords(doc, owner) : rulesBaseName(f.path), owner, ...counts(f) };
  });
  const file = open ? own.find((f) => f.path === open) : undefined;
  return {
    files,
    owners: files.flatMap((f) => (f.owner ? [f.owner] : [])),
    errors: prog.errors,
    open: file ? editorView(doc, prog, file) : null,
  };
}

function editorView(doc: BoardDoc, prog: Program, file: SourceFile): RulesEditorView {
  const env = prog.env;
  const named = kindName(env);
  const words: Completion[] = [
    ...KEYWORDS.filter((k) => k !== 'each').map((k): Completion => ({ label: k === 'for' ? 'for each' : k, type: 'keyword', info: KEYWORD_MEANING[k] })),
    ...Object.entries(BUILTIN_VALUES).map(([name, v]): Completion => ({ label: name, type: 'variable', detail: describeTy(v.ty, named), info: v.doc })),
    ...Object.entries(FUNCTIONS).map(([name, f]): Completion => ({ label: name, type: 'function', info: f.doc })),
    ...[...prog.defines.values()].filter((d) => !FUNCTIONS[d.decl.name]).map((d): Completion => ({ label: d.decl.name, type: 'function', detail: d.returns ? describeTy(d.returns, named) : undefined, info: `Defined in ${d.file.path === LIBRARY_PATH ? 'the starter library' : d.file.path}.` })),
    ...Object.keys(NAMED_TYPES).map((name): Completion => ({ label: name, type: 'type' })),
    ...[...env.kindTypes.keys()].filter((n) => !NAMED_TYPES[n]).map((name): Completion => ({ label: name, type: 'type' })),
    ...[...env.idKinds].sort().map((k): Completion => ({ label: k, type: 'constant', info: `IDs of this kind: ${k}.…` })),
  ];
  const events: Completion[] = [
    ...Object.entries(EVENTS).map(([name, e]): Completion => ({ label: name, type: 'event', info: e.doc })),
    ...prog.actions.map((a): Completion => ({ label: a.decl.name, type: 'event', info: 'An action, as an event.' })),
    ...[...prog.defines.values()].map((d): Completion => ({ label: d.decl.name, type: 'event', info: 'A define, as an event.' })),
  ];
  const ids: Record<string, Completion[]> = {};
  for (const [id, ty] of env.ids) {
    const at = id.indexOf('.');
    (ids[id.slice(0, at)] ??= []).push({ label: id.slice(at + 1), type: 'constant', detail: describeTy(ty, named) });
  }
  const scopes = file.locals.map(({ decl, names }) => ({
    from: decl.from,
    to: decl.to,
    names: names.map((n) => ({ name: n.name, at: n.at, detail: describeTy(n.ty, named), members: members(env, prog.props, n.ty) })),
  }));
  const builtins: Record<string, Completion[]> = {};
  for (const [name, v] of Object.entries(BUILTIN_VALUES)) builtins[name] = members(env, prog.props, v.ty);
  if (file.owner) builtins.self = members(env, prog.props, file.owner.self);
  const all = new Map<string, Completion>();
  for (const k of ['thing', 'node', 'zone', 'player', 'stage', 'turn', 'channel', 'resource', 'template', 'component', 'node_type', 'channel_type', 'game'] as const)
    for (const c of members(env, prog.props, { k } as Ty)) if (!all.has(c.label)) all.set(c.label, { ...c, detail: undefined });
  const owner = rulesOwnerId(file.path);
  return {
    path: file.path,
    text: file.text,
    name: owner ? ownerWords(doc, owner) : rulesBaseName(file.path),
    ownerLabel: owner ? ownerWords(doc, owner) : null,
    problems: file.problems.map((p) => ({ ...p, ...lineCol(file.text, p.from) })),
    complete: { words, events, ids, scopes, builtins, anyMembers: [...all.values()].sort((a, b) => a.label.localeCompare(b.label)) },
  };
}
