import { indexOf, type BoardDoc } from '../board/model';
import { OpError, type OpResult } from '../board/opsBase';
import { makeId } from '../project/ids';
import { isRulesPath, RULES_DIR, RULES_EXT, rulesBaseName, rulesOwnerId, rulesPathFor, type RulesSource } from './source';

/**
 * Edits to the rules files, as data, like every other edit (`board/ops.ts`), so they
 * share the design's undo history and the file is written back with the rest.
 *
 *   add-rules     a new file: the game's own (named), or the one written on an ID
 *   set-rules     a file's text, as typed in the editor
 *   rename-rules  a game file's name (a file written on something is named by its ID)
 *   delete-rules  a file
 */
export type RulesOp =
  | { op: 'add-rules'; name?: string; owner?: string }
  | { op: 'set-rules'; path: string; text: string }
  | { op: 'rename-rules'; path: string; name: string }
  | { op: 'delete-rules'; path: string };

export const RULES_OPS: ReadonlySet<string> = new Set(['add-rules', 'set-rules', 'rename-rules', 'delete-rules']);

/** What the owners of rules files can be: stages, node and channel types, templates and components. */
export function canOwnRules(doc: BoardDoc, id: string): boolean {
  const index = indexOf(doc);
  return index.stages.has(id) || index.nodeTypes.has(id) || index.channelTypes.has(id) || index.templates.has(id) || index.components.has(id);
}

const byPath = (a: RulesSource, b: RulesSource) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

function fileOrThrow(doc: BoardDoc, path: string): RulesSource {
  const f = doc.rules.find((r) => r.path === path);
  if (!f) throw new OpError(`${path} is not a rules file of this project.`);
  return f;
}

/** A game file's path from a name: “Scoring” is rules/scoring.rules, or scoring_2 when that is taken. */
function gamePath(doc: BoardDoc, name: string, except?: string): string {
  const taken = new Set(doc.rules.filter((r) => r.path !== except && !rulesOwnerId(r.path)).map((r) => `rules.${rulesBaseName(r.path)}`));
  const id = makeId('rules', name.trim() || 'rules', taken);
  return `${RULES_DIR}/${id.slice(id.indexOf('.') + 1)}${RULES_EXT}`;
}

export function applyRulesOp(doc: BoardDoc, op: RulesOp): OpResult {
  switch (op.op) {
    case 'add-rules': {
      if (op.owner) {
        if (!canOwnRules(doc, op.owner)) throw new OpError(`Rules can be written on stages, node and channel types, templates and components; ${op.owner} is none of these.`);
        const path = rulesPathFor(op.owner);
        if (doc.rules.some((r) => r.path === path)) return { doc, select: [path] };
        return { doc: { ...doc, rules: [...doc.rules, { path, text: '' }].sort(byPath) }, select: [path] };
      }
      const path = gamePath(doc, op.name ?? 'Rules');
      return { doc: { ...doc, rules: [...doc.rules, { path, text: '' }].sort(byPath) }, select: [path] };
    }

    case 'set-rules': {
      const f = fileOrThrow(doc, op.path);
      if (f.text === op.text) return { doc };
      return { doc: { ...doc, rules: doc.rules.map((r) => (r.path === op.path ? { ...r, text: op.text } : r)) } };
    }

    case 'rename-rules': {
      const f = fileOrThrow(doc, op.path);
      if (rulesOwnerId(f.path)) throw new OpError(`${f.path} is named by what it is written on; rename that instead.`);
      const path = gamePath(doc, op.name, f.path);
      if (path === f.path) return { doc, select: [path] };
      if (!isRulesPath(path)) throw new OpError(`${op.name} cannot name a rules file.`);
      return { doc: { ...doc, rules: doc.rules.map((r) => (r.path === f.path ? { ...r, path } : r)).sort(byPath) }, select: [path], message: `Renamed ${f.path} to ${path}.`, tone: 'ok' };
    }

    case 'delete-rules': {
      fileOrThrow(doc, op.path);
      return { doc: { ...doc, rules: doc.rules.filter((r) => r.path !== op.path) }, select: [] };
    }
  }
}
