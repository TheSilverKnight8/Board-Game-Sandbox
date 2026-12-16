import type { BoardDoc } from '../board/model';
import type { Decl } from './ast';
import { checkProgram } from './check';
import { makeEnv, type Env, type PropInfo } from './env';
import { LIBRARY_PATH, LIBRARY_SOURCE } from './library';
import { parse, type Parsed } from './parse';
import type { Problem } from './tokens';
import type { Ty } from './types';

/**
 * A project's rules taken together: every rules file parsed and checked, with what each
 * is written on (Caleb: rules on templates and components too), and the rules, actions,
 * defines and properties they declare, in the order they run.
 */

export const RULES_DIR = 'rules';
export const RULES_EXT = '.rules';

export interface RulesSource {
  path: string;
  text: string;
}

export type OwnerKind = 'stage' | 'node_type' | 'channel_type' | 'template' | 'component';

/** What a rules file is written on; `self` in it has this type. */
export interface Owner {
  id: string;
  kind: OwnerKind;
  self: Ty;
}

export interface SourceFile {
  path: string;
  text: string;
  parsed: Parsed;
  owner: Owner | null;
  /** In a folder for something that is not there (rules/stage/gone.rules): already reported, so `self` stays quiet. */
  misplaced: boolean;
  problems: Problem[];
  /** Names each declaration brings into being before a point, with their types, for completion. */
  locals: { decl: Decl; names: { name: string; ty: Ty; at: number }[] }[];
}

export interface DefineInfo {
  file: SourceFile;
  decl: Decl & { k: 'define' };
  params: Ty[];
  returns: Ty | null;
}

export interface Program {
  env: Env;
  /** The library first, then the game's own files, then the files on stages, types, templates and components, each in path order. */
  files: SourceFile[];
  defines: Map<string, DefineInfo>;
  actions: { file: SourceFile; decl: Decl & { k: 'action' } }[];
  props: Map<string, PropInfo[]>;
  propDecls: { file: SourceFile; decl: Decl & { k: 'property' }; on: PropInfo['on']; ty: Ty }[];
  rules: { file: SourceFile; decl: Decl & { k: 'rule' } }[];
  /** Whether any file has an error (a playtest then runs without rules, after saying why). */
  errors: number;
}

/** Whether a path is a rules file, and where it goes: the game's own, or on something. */
export function isRulesPath(path: string): boolean {
  return path.startsWith(`${RULES_DIR}/`) && path.endsWith(RULES_EXT) && path.length > RULES_DIR.length + 1 + RULES_EXT.length;
}

/** The file that holds the rules written on an ID: rules/node_type/water.rules. */
export function rulesPathFor(id: string): string {
  const dot = id.indexOf('.');
  return `${RULES_DIR}/${id.slice(0, dot)}/${id.slice(dot + 1)}${RULES_EXT}`;
}

/** The ID a rules file is written on, or null for the game's own files. */
export function rulesOwnerId(path: string): string | null {
  const rel = path.slice(RULES_DIR.length + 1, -RULES_EXT.length);
  const parts = rel.split('/');
  return parts.length === 2 ? `${parts[0]}.${parts[1]}` : null;
}

function ownerOf(env: Env, path: string): { owner: Owner | null; problem: string | null } {
  const rel = path.slice(RULES_DIR.length + 1, -RULES_EXT.length);
  const parts = rel.split('/');
  if (parts.length === 1) return { owner: null, problem: null };
  if (parts.length > 2) return { owner: null, problem: `${path} is too deep: rules go in rules/, or in rules/<kind>/<name>.rules for a stage, type, template or component.` };
  const id = `${parts[0]}.${parts[1]}`;
  const ty = env.ids.get(id);
  if (!ty) return { owner: null, problem: `There is no ${id}, so these rules are written on nothing. Rename the file, or make ${id}.` };
  switch (ty.k) {
    case 'stage':
      return { owner: { id, kind: 'stage', self: ty }, problem: null };
    case 'node_type':
      return { owner: { id, kind: 'node_type', self: { k: 'node' } }, problem: null };
    case 'channel_type':
      return { owner: { id, kind: 'channel_type', self: { k: 'channel' } }, problem: null };
    case 'template':
      return { owner: { id, kind: 'template', self: { k: 'thing', kind: env.kindOf.get(id) ?? null, template: id } }, problem: null };
    case 'component': {
      const template = env.templateOf.get(id)!;
      return { owner: { id, kind: 'component', self: { k: 'thing', kind: env.kindOf.get(template) ?? null, template, component: id } }, problem: null };
    }
  }
  return { owner: null, problem: `Rules can be written on stages, node and channel types, templates and components; ${id} is none of these.` };
}

/** Run order: the game's own files first, then the files on things, each in path order. */
export function sortRulesPaths(paths: string[]): string[] {
  const depth = (p: string) => p.split('/').length;
  return [...paths].sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : a > b ? 1 : 0));
}

export function compile(doc: BoardDoc, sources: readonly RulesSource[]): Program {
  const env = makeEnv(doc);
  const byPath = new Map(sources.map((s) => [s.path, s.text]));
  const files: SourceFile[] = [];
  const add = (path: string, text: string) => {
    const parsed = parse(text);
    const { owner, problem } = path === LIBRARY_PATH ? { owner: null, problem: null } : ownerOf(env, path);
    const problems = [...parsed.problems];
    if (problem) problems.unshift({ from: 0, to: Math.max(0, text.indexOf('\n') === -1 ? text.length : text.indexOf('\n')), message: problem, severity: 'error' });
    files.push({ path, text, parsed, owner, misplaced: !!problem, problems, locals: [] });
  };
  add(LIBRARY_PATH, LIBRARY_SOURCE);
  for (const path of sortRulesPaths([...byPath.keys()])) add(path, byPath.get(path)!);
  const prog: Program = { env, files, defines: new Map(), actions: [], props: new Map(), propDecls: [], rules: [], errors: 0 };
  checkProgram(prog);
  prog.errors = files.reduce((n, f) => n + f.problems.filter((p) => p.severity === 'error').length, 0);
  return prog;
}

/** A file's line and column (from 1) at an offset, for messages. */
export function lineCol(text: string, offset: number): { line: number; col: number } {
  let line = 1;
  let last = 0;
  for (let i = 0; i < offset && i < text.length; i++)
    if (text[i] === '\n') {
      line++;
      last = i + 1;
    }
  return { line, col: offset - last + 1 };
}
